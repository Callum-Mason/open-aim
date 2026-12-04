# Project index

This is a map of the openVaim codebase for feature work. The repository contains the Electron desktop shell, the locally served game, Studio, scenarios, tools, documentation, and the game assets. The working tree currently tracks `main` from the personal fork; `upstream` points to `unkwsr/open-aim`.

## Start here

| If the feature changes… | Start with… |
| --- | --- |
| App startup, HTTP serving, offline behavior, or injected game assets | [`app/main.js`](../app/main.js) |
| Electron-to-page bridge or a native window capability | [`app/preload.js`](../app/preload.js), then the matching IPC handler in `app/main.js` |
| Lobby, pause, results, or in-game HUD | The relevant module in [`app/`](../app/) and its injection list in `app/main.js` |
| Creator / Studio editing | [`app/studio/studio.js`](../app/studio/studio.js), [`app/studio/index.html`](../app/studio/index.html), and the focused module below |
| Bots, movement, maps, geometry, or 3D preview in Studio | `app/studio/drill.js`, `arena.js`, `map-data.js`, `transform.js`, `strafe.js`, `view3d.js`, `detailed-map.js`, or `agent-models.js` |
| Training drill content | [`scenarios/`](../scenarios/), [`docs/scenario-format.md`](scenario-format.md), [`scripts/build-scenarios.mjs`](../scripts/build-scenarios.mjs) |
| Match replay import | `app/replay-import-ipc.js`, `app/preload.js`, Studio library in `app/studio/studio.js`, and Rust parser in `tools/replay-importer/` |
| Game asset replacement or a game script patch | [`app/site/`](../app/site/) (overlay) and [`base/`](../base/) (fallback); see [`docs/game-files.md`](game-files.md) |
| Settings import | `app/valorant-import.js`, `app/valorant-import-ui.js`, `app/valorant-import-ipc.js`, `docs/valorant-settings-import.md` |
| Workshop / community feed | `app/community-workshop.js`, `app/community-feed.js`, and related `aim:workshop:*` handlers in `app/main.js` |
| Packaging or release process | `app/package.json`, `docs/releasing.md`, `docs/release-updates.md` |

## Runtime layout

1. `app/main.js` starts the Electron app and local HTTP server, routes local API requests, serves Studio, and resolves game files from `app/site/` first and `base/` second.
2. Electron opens the locally served game. `app/preload.js` exposes the narrow desktop bridge used by renderer modules.
3. Renderer-side app modules in `app/` are added to game pages by the script/style injection configuration in `app/main.js`.
4. The Studio is a separate renderer at `/studio/`; its page and editor modules live in `app/studio/`.
5. `scripts/build-scenarios.mjs` combines the JSON drills under `scenarios/` into generated `app/training-set.json`. `npm start` and `npm run build` run the generator first.

The built game is an overlay on the checked-in upstream game files. Avoid editing `base/` when an override belongs in `app/site/`; inspect the corresponding URL path in both trees before changing game behavior.

## Top-level directories

| Path | Contents |
| --- | --- |
| `app/` | Electron shell, renderer modules, Studio, translations, rebuilt game overlay, and package configuration |
| `app/studio/` | Creator UI, drill conversion, map data, geometry and 3D previews |
| `app/site/` | Rebuilt or replaced game files served ahead of `base/` |
| `base/` | Original game files and large game data/assets used as fallback |
| `scenarios/` | Built-in drills as individual JSON documents |
| `scripts/` | Scenario generation and repository-level scripts |
| `tools/` | Asset import/build/patch helpers, map tooling, and diagnostics |
| `docs/` | Architecture, file layout, drill schema, settings import, and release notes |
| `examples/` | Starter scenario and usage notes |

## Useful module groups in `app/`

- **Shell and data:** `main.js`, `preload.js`, `backups.js`, `studio-store.js`, `studio-launch.js`.
- **Navigation and lobby:** `lobby-bar.js`, `startup-screen.js`, `page-watch.js`, `smooth-scroll.js`, `interface-mode.js`.
- **Training feedback:** `enemy-rank.js`, `enemy-rank-cards.js`, `drill-shuffle.js`, `shooting-error.js`, `frame-meter.js`, `frame-log.js`, `performance-recorder.cjs`.
- **Weapons and visuals:** `collection.js`, `agent-picker.js`, `sniper-scopes.js`, `advanced-tracers.js`, `angle-aids.js`, `hit-sound.js`, `fan-audio.js`.
- **Community:** `community-feed.js`, `community-workshop.js` plus workshop routes and IPC handlers in `main.js`.
- **Settings and localization:** `video-settings.js`, `valorant-import*.js`, `language.js`, `i18n/`, `theme-esports.css`, `ui.css`, `offline.css`.

## Project commands

Run these from `app/`:

```bash
npm install
npm start
npm run check
npm run build
```

`npm start` launches Electron and uses the installed Electron runtime. The app writes to the same per-user data area as an installed copy. Build requirements and the documented local data warning are in [`docs/architecture.md`](architecture.md) and [`README.md`](../README.md).

## Existing documentation

- [`architecture.md`](architecture.md) — app layers, data locations, scenarios.
- [`game-files.md`](game-files.md) — `app/site/` overlay and `base/` fallback.
- [`scenario-format.md`](scenario-format.md) — drill schema and validation.
- [`valorant-settings-import.md`](valorant-settings-import.md) — settings import behavior.
- [`next-bot-xray.md`](next-bot-xray.md) — bot model inspection notes.
- [`releasing.md`](releasing.md), [`release-updates.md`](release-updates.md) — release/build workflow.

## Finding code quickly

Use `rg --files` to list tracked and untracked files and `rg -n "term" app scripts scenarios` to find implementations and call sites. There are thousands of files because `base/`, `app/site/`, and other asset directories contain game assets; the executable app logic is concentrated in `app/*.js`, `app/*.cjs`, `app/*.mjs`, `app/studio/`, and `scripts/`.
