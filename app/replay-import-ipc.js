const { app, dialog, ipcMain } = require("electron");
const { execFile } = require("child_process");
const fs = require("fs/promises");
const path = require("path");
const crypto = require("crypto");

const selections = new Map();
const running = new Map();
const MAX_REPLAY_BYTES = 1024 * 1024 * 1024;
const MAX_OUTPUT_BYTES = 256 * 1024 * 1024;

function register(getWindow) {
  function check(event) {
    const window = getWindow();
    if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) {
      throw new Error("Replay import is only available in the trainer window.");
    }
  }

  function helperPath() {
    return app.isPackaged
      ? path.join(process.resourcesPath, "openvaim-replay-importer.exe")
      : path.join(__dirname, "..", "tools", "replay-importer", "target", "release", "openvaim-replay-importer.exe");
  }

  function run(token, args) {
    if (running.has(token)) throw new Error("A replay operation is already running.");
    return new Promise((resolve, reject) => {
      const child = execFile(helperPath(), args, {
        windowsHide: true, timeout: 10 * 60 * 1000, maxBuffer: MAX_OUTPUT_BYTES,
      }, (error, stdout, stderr) => {
        running.delete(token);
        if (error) {
          const message = String(stderr || "").trim().split(/\r?\n/).pop();
          reject(new Error(message || (error.killed ? "Replay import was cancelled or took too long." : "Could not read this VALORANT replay.")));
        } else {
          try { resolve(JSON.parse(stdout)); }
          catch { reject(new Error("The replay reader returned an invalid result.")); }
        }
      });
      running.set(token, child);
    });
  }

  ipcMain.handle("aim:replay:choose", async event => {
    check(event);
    const result = await dialog.showOpenDialog(getWindow(), {
      title: "Choose a VALORANT match replay",
      properties: ["openFile"],
      filters: [{ name: "VALORANT replay", extensions: ["vrf"] }],
    });
    if (result.canceled || !result.filePaths.length) return null;
    const replayPath = result.filePaths[0];
    const stat = await fs.stat(replayPath);
    if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_REPLAY_BYTES) {
      throw new Error("Replay files must be between 1 byte and 1 GB.");
    }
    const token = crypto.randomBytes(18).toString("hex");
    selections.set(token, replayPath);
    if (selections.size > 8) selections.delete(selections.keys().next().value);
    return { token, name: path.basename(replayPath) };
  });

  ipcMain.handle("aim:replay:inspect", async (event, token) => {
    check(event);
    const replayPath = selections.get(String(token));
    if (!replayPath) throw new Error("Choose the replay file again.");
    return run(String(token), ["inspect", replayPath]);
  });

  ipcMain.handle("aim:replay:round", async (event, token, roundOrdinal) => {
    check(event);
    const replayPath = selections.get(String(token));
    const ordinal = Number(roundOrdinal);
    if (!replayPath) throw new Error("Choose the replay file again.");
    if (!Number.isInteger(ordinal) || ordinal < 0 || ordinal > 99) throw new Error("Invalid round selection.");
    return run(String(token), ["round", replayPath, String(ordinal)]);
  });
  ipcMain.handle("aim:replay:cancel", (event, token) => {
    check(event);
    const child = running.get(String(token));
    if (child) child.kill();
    return !!child;
  });
}

module.exports = { register };
