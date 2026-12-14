**English** · [Français](DESKTOP.fr.md)

# Atlas OS — desktop app (Windows)

Atlas OS ships as an installable Windows program built with Electron and electron-builder. The app
is the same code as the web build: the desktop shell starts the built server on this PC only and
opens a window on it. Nothing is sent over the internet.

## Commands

| Command                 | What it does                                                                                                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run electron:dev`  | Development: starts `next dev` and an Electron window on it (developer tools available). Uses the project's own `data/` folder.                                          |
| `npm run build:server`  | Builds the server for the desktop app (`.next/standalone`).                                                                                                              |
| `npm run dist:dir`      | Builds the server, then an unpacked app in `release/win-unpacked` (quick check, no installer).                                                                           |
| `npm run dist:win`      | Builds the server, then the Windows installer `release/Atlas-OS-Setup-<version>.exe` (NSIS).                                                                             |
| `npm run dist:smoke`    | Starts the built app twice on a throw-away data folder and checks the essentials (window, version, empty database, create + keep data, internet blocked, Ollama bridge). |
| `npm run electron:icon` | Redraws `build/icon.png` from `src/app/icon.svg`.                                                                                                                        |

The version is `version` in `package.json` (it is shown in the sidebar and in Settings).

## Where the data lives

Everything the app keeps is in one folder per Windows user: `%APPDATA%\Atlas OS`
(`C:\Users\<you>\AppData\Roaming\Atlas OS`).

- `data\atlas-pgdata\` — the database (an embedded PostgreSQL, PGlite). **The documents of the Vault
  are stored inside it** (table `document_files`), so one folder holds everything.
- `data\atlas-pgdata.lock` — marks the database as open (removed on exit).
- `logs\atlas-os.log` — what the app and its server logged (no personal content).
- the rest (`Cache`, `Local Storage`, …) — the window's own cache and the interface preferences
  (theme, sounds, mascot, timer sessions, assistant choice).

The installer only writes to the install folder; **uninstalling or updating never touches
`%APPDATA%\Atlas OS`**. On a first launch the database is created from `db/migrations`; the public
demo data (`src/seed/neutral-fr.ts`) is development-only and never part of the installed app.

## What stays local

- The server listens on `127.0.0.1` only, on a free port chosen at each launch, and asks for a
  secret generated at each launch that only the app's window knows (`ATLAS_DESKTOP_TOKEN`).
- The window blocks every request that is not to this PC. The only exception is the update check
  (see Updates), made by the app itself and never by a page.
- Links to web pages (e.g. the Ollama download page) open in the default browser.
- The assistant talks to the Ollama on this PC (`http://127.0.0.1:11434`) from the app's own
  server (`/api/ollama/*`), so there is no CORS problem and no data leaves the machine.

## First launch on Windows

The installer is **not code-signed yet**. Windows SmartScreen will show “Windows protected your PC”
(“Unknown publisher”; on a French Windows: “Windows a protégé votre PC”): choose **More info → Run
anyway** (“Informations complémentaires → Exécuter quand même”). A code-signing certificate is a
later step. The Windows firewall may ask once whether to allow the app: the server only listens on
127.0.0.1, so declining is fine.

## Updates

Automatic updates use `electron-updater` and the `publish` block of `electron-builder.yml` (GitHub
Releases). The release workflow (`.github/workflows/release.yml`) uploads, besides the installer,
`latest.yml` and the `.blockmap` file: the app reads `latest.yml` to learn the newest version.

- `electron/updater.cjs` checks at launch (after 15 s), then every 4 hours, unless the person turned
  it off (`updater.json` in the data folder). Nothing is downloaded or installed without a click:
  "Télécharger", then "Redémarrer et installer". `%APPDATA%\Atlas OS` is never touched.
- The page reaches it through `window.atlasDesktop.updates` (`electron/preload.cjs`); the notice is
  `src/components/shell/UpdateNotice.tsx`, the controls are in Settings → Language and workspace.
- Network rule: a request from a page of the window may only go to this PC. The updater's own
  requests (made by the main process, so with no page id) may also reach `https://` GitHub release
  hosts and nothing else (`isUpdateRequest` in `updater.cjs`, covered by tests).
- electron-updater travels in `resources/updater/node_modules` (`scripts/stage-updater.mjs`).
- Test without publishing: serve a folder holding the new installer and `latest.yml` on a local
  address and start the old app with `ATLAS_UPDATE_URL=http://127.0.0.1:<port>/` (local addresses
  only: any other host is refused).
- Errors are words, not codes: no connection, no published version, interrupted download, incomplete
  file, or a failed check; the person's data is never at risk.

## My data: backups, data folder, two PCs

**Settings → My data** (desktop app) holds three things.

- **Export / import.** _Export my data_ writes one `.atlasbackup` file (a renamed zip) with everything:
  `manifest.json` (Atlas OS version, date, device name, counts per category), `database/pgdata.tar.gz`
  (the whole database: projects, tasks, notes, work history, settings and the Vault documents with
  their files), `preferences.json` (theme, sounds, mascot, timer, assistant choice) and a readable copy
  of every Vault file in `documents/`. _Import_ checks the file first (valid zip, manifest, checksum,
  not made by a newer version, database readable; an older database is migrated automatically), shows
  what it holds, and offers **Merge** (adds what is missing; the most recent version of a shared item
  wins; everything in one transaction) or **Replace** (irreversible from the app, hence an explicit
  confirmation). A **safety copy** of the current data is always written first, in
  `<data folder>/sauvegardes/securite/`. A replacement is finished at the next start-up (two renames);
  the previous data stays beside the new until it has started, and is put back if it does not.
- **Data location.** The data folder defaults to `%APPDATA%\Atlas OS` and can be any folder, such as a
  OneDrive, Google Drive, Dropbox or Syncthing folder. The choice is kept in `location.json` in
  `%APPDATA%\Atlas OS` (it stays on the device). When changing, the data is _moved_ (copied, checked,
  then removed from the old folder), or the folder is _used as it is_ (a second PC pointing at a folder
  that already holds data); replacing a folder's data sets the old data aside, never deletes it.
- **Automatic backup.** One `.atlasbackup` a day in a chosen folder (`AtlasOS-sauvegarde-auto-YYYY-MM-DD`),
  keeping the 7 newest. Only files with exactly that name pattern are ever removed.

**Two PCs, one folder.** While Atlas OS is open it keeps `atlas.lock` in the data folder (device name,
time) up to date every 30 s and removes it on exit. A lock younger than 2 minutes held by another
device shows _Atlas OS is already open on <device>_, with _read-only_ (a private copy is opened, every
write is refused), _force_ or _quit_. An older lock is treated as abandoned. If another device takes the
lock while this one is open, it offers to reload. The preferences are mirrored in `preferences.json` in
the data folder, so a second PC looks the same.

**Known limits.** Cloud sync was not tested with a real service (only ordinary folders). The activity log and the preferences are not merged in Merge mode. After a sudden stop the lock stays active for up to 2 minutes. Everything stays 100% local: no account, no server.

Tests: `tests/api/backup.test.ts`, `tests/unit/electron-data.test.ts`,
`src/components/lenses/my-data-card.test.tsx`.

## Calendar: where your planned work shows

The **Month**, **Week** and **Day** views show your deadlines (full colour), your reminders (dashed)
and the work planned for you (tinted, with a bar in the project's colour and its hour). Click a
planned block to open its task. It is not dragged: change the task, its due date or the project order
and the plan follows.

The **Planning** view lists the same plan day by day, with why each task is there. The plan starts
today and covers 28 days. A locked project (padlock) stays visible in **Planning** only, marked with a
padlock: it is not in Month, Week or Day, in the .ics file, in an external calendar or on the phone.
More in [PLANNING.md](PLANNING.md).

### Task intensity

Each task is **light**, **medium** (the default) or **heavy**: choose it in the task's sheet, or in
its form. By default the plan puts at most one heavy task in a day and fills the rest with light and
medium ones; change the number (or remove the limit) in **Calendar › Planning › Your days**.
Deadlines come first: an overdue task, one due that day, or one that would otherwise miss its
deadline goes over the limit, and the plan says so under its name. Only heavy and light tasks are
marked in the plan.

### Not finished

**Not finished**, in a task's sheet or on its line in **Planning**, keeps a note for next time (where
you are, the next step) and the time left. The proposed time is the task's effort (1 h without one)
minus what the timer and the stopwatch measured on it; change it as you like. The task leaves today
and comes back on your next working day, marked **Resuming**, with its note next to it, ahead of the
ordinary project order (overdue work and deadlines still come first). Because the plan is recomputed,
the time freed today is filled with other work. **Remove the note** puts the task back as before. The
note of a locked project never goes to the phone or into the .ics file; the notes of other projects
do, next to their task. External calendars never receive notes.

**From the phone** (phone app 1.0 or newer): the phone sends “Not finished” at its next sync, while
Atlas OS is open, and the window says so. If you had also changed it on the PC in between, nothing is
thrown away: both notes and both times are kept in the note, and the more recent one counts for the
plan. A task you finished or deleted in the meantime is not reopened; the note and time are filed on
it.

## Phone: closing the window (light standby)

While at least one phone is paired, closing the window does not quit: Atlas OS keeps a small icon
near the clock so the phone can still sync. Before that it prepares each phone's sealed copy of the
plan, **stops the database and releases the data folder lock**, exactly as when quitting. Only the
small phone server stays.

- The plan is **not recomputed** in standby: a task left undone is placed again the next time you
  open Atlas OS. The copy covers 28 days.
- The prepared copy lives in memory only. If the data folder is opened elsewhere (another PC), it is
  dropped and Atlas OS quits.
- Open Atlas OS again from the icon, or by starting it as usual. **Quit Atlas OS** (icon or File
  menu) quits for good.
- To quit when the window closes, turn off **Settings › Phone › Stay available when the window is
  closed**. Without a paired phone, closing the window always quits.

## Other platforms

`electron-builder.yml` has commented `mac` and `linux` blocks, and the shell code already branches on
`process.platform` (menu). Add the block, an `.icns` icon on macOS, and a `dist:mac` / `dist:linux`
script.
