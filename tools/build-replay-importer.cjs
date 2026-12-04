const { execFileSync } = require("child_process");
const path = require("path");

const crate = path.join(__dirname, "replay-importer");
try {
  execFileSync("cargo", ["build", "--release"], { cwd: crate, stdio: "inherit" });
} catch (error) {
  console.error("Could not build the replay importer. Install the Rust 1.86+ toolchain and try again.");
  process.exitCode = error.status || 1;
}
