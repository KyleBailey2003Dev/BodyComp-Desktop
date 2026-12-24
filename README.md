# Body Forge

Body Forge is a local-first Windows desktop Electron app, separate from the hosted web application. Desktop-only changes here do not alter the web deployment.

The renderer loads packaged files and calls a narrow Electron IPC bridge. SQLite and migrations run in the Electron main process; there is no local HTTP listener, server process, or network account service. The database is stored under Electron's per-user data directory at `%APPDATA%\bodycomp-desktop` on Windows.

The app uses Electron 44's bundled `node:sqlite` runtime and has integration coverage for migrations, persistence, profile isolation, and backups. Node currently marks this API Release Candidate; review its status and behavior before each Store release.

The dashboard offers optional progression suggestions from the last three usable
sessions per exercise. Load increases require repeated top-set performance and
recorded RIR; bodyweight sets receive rep-only suggestions. Suggested sets are
prefilled for review and can be edited before saving.

## Development

Requirements: Node.js 22.12 or newer and npm. For Windows setup commands,
including the PowerShell `npm.cmd` workaround, see [DEVELOPMENT.md](DEVELOPMENT.md).
The app works offline after installation. Run `npm test` for SQLite
persistence, profile isolation, validation, and backup/restore tests.
The recovery map uses the locally bundled `body-muscles` library; its Apache
license and attribution notice are included with the packaged dependency.

The database is created and migrated on first launch. In Settings, users can export an encrypted full-profile backup or restore one after validation and confirmation. The live database must stay in the app-data folder. Settings also offers opt-in cloud-folder sync: encrypted full-profile snapshots are written to a `Body Forge` folder inside one picked cloud folder (such as OneDrive), which becomes the single data location for every device. When the picked folder is inside a detected cloud root, Body Forge also records a small plaintext location pointer (`<cloud root>\Body Forge Sync\location.json`, paths only — never data or secrets) so other devices resolve the same folder automatically: enable sync there with the same passphrase and the newest recorded snapshot is joined and pulled, with no folder picking. Automatic pull applies a newer remote snapshot only on clean devices (no unsynced local changes) and only behind migration, validation, and a local safety snapshot; it is on by default, and users who turn it off keep their choice. Conflicts between a newer remote and unsynced local changes keep the manual review UI.

## Local profiles

Body Forge is offline-first. Each local profile has an independent SQLite database under Electron's per-Windows-user application-data directory. Select or create a profile on launch; no online account or environment configuration is required.

## Release

The current Windows Store and direct-build procedures, release gates, and privacy notes are in [STORE_DEPLOYMENT.md](STORE_DEPLOYMENT.md). The Forge MSIX maker is currently experimental; validate each toolchain update and package on a clean Windows install before submission. Store publisher identity, signing credentials, listing assets, and certification are not configured in this repository.
