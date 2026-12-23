const crypto = require("node:crypto");
const fs = require("node:fs");
const {
  encodeBackup,
  removeDatabaseFiles,
  requirePassphrase,
  temporaryPath,
  writeSnapshot,
} = require("./backup");
const {
  findCloudFolderPath,
  isUsableFolder,
  listCloudFolderCandidates,
  syncFilePath,
  syncFolderFor,
} = require("./onedrive");
const { openRawDatabase } = require("./database");

// OneDrive sync policy (documented in README.md and STORE_DEPLOYMENT.md):
// - Sync is upload-only. Body Forge periodically uploads an encrypted
//   snapshot of the active profile's database to a "Body Forge" folder inside
//   the user's OneDrive directory, using the same .bodycomp format as manual
//   exports so the file can always be restored through the existing,
//   confirmation-heavy restore flow.
// - Records are never downloaded or restored automatically. If the remote
//   file is newer than this device's last successful upload, sync skips the
//   upload and reports the conflict; the user decides whether to restore the
//   remote file manually or explicitly overwrite it.
// - The sync passphrase is stored encrypted with Electron safeStorage (DPAPI)
//   and is never exposed to the renderer. The snapshot uploaded to OneDrive
//   has its local sync_settings row removed so the encrypted passphrase blob
//   never leaves this machine.
const SYNC_INTERVAL_MS = 30 * 1000;

function fail(message) {
  throw new Error(message);
}

function openSyncSettings(registry) {
  registry.exec(`CREATE TABLE IF NOT EXISTS sync_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    enabled INTEGER NOT NULL DEFAULT 0,
    folder_path TEXT,
    passphrase_encrypted BLOB,
    last_synced_at TEXT,
    last_error TEXT
  );
  INSERT OR IGNORE INTO sync_settings (id, enabled) VALUES (1, 0);`);
}

function readSyncSettings(registry) {
  return registry.prepare("SELECT * FROM sync_settings WHERE id = 1").get();
}

function decryptPassphrase(safeStorage, blob) {
  if (!blob || !safeStorage?.isEncryptionAvailable()) return null;
  try {
    return safeStorage.decryptString(blob);
  } catch {
    return null;
  }
}

function readRemoteState(targetPath) {
  if (!fs.existsSync(targetPath)) return null;
  try {
    const contents = JSON.parse(fs.readFileSync(targetPath, "utf8"));
    if (typeof contents?.createdAt === "string") return { createdAt: contents.createdAt };
    return null;
  } catch {
    return null;
  }
}

function createSyncService({ database, safeStorage }) {
  openSyncSettings(database);
  const settings = () => readSyncSettings(database);
  let timer = null;
  let running = false;

  function encryptionAvailable() {
    return Boolean(safeStorage?.isEncryptionAvailable());
  }

  function persistError(message) {
    database
      .prepare("UPDATE sync_settings SET last_error = ? WHERE id = 1")
      .run(message);
  }

  function isRemoteNewer(remote, lastSyncedAt) {
    if (!remote) return false;
    if (!lastSyncedAt) return true;
    const remoteTime = Date.parse(remote.createdAt);
    const syncedTime = Date.parse(lastSyncedAt);
    if (Number.isNaN(remoteTime) || Number.isNaN(syncedTime)) return true;
    return remoteTime > syncedTime;
  }

  function removeSyncSettingsFromSnapshot(snapshotPath) {
    // The snapshot is a full database file copy, so it would otherwise carry
    // this machine's DPAPI-encrypted passphrase blob into the synced folder.
    const snapshot = openRawDatabase(snapshotPath);
    try {
      snapshot.exec("DROP TABLE IF EXISTS sync_settings");
      // VACUUM rebuilds the file so freed pages cannot retain the old
      // passphrase blob bytes.
      snapshot.exec("VACUUM");
      snapshot.pragma("wal_checkpoint(TRUNCATE)");
    } finally {
      snapshot.close();
    }
  }

  function currentStatus() {
    const row = settings();
    const folderPath = row.folder_path || null;
    const target = folderPath ? syncFilePath(folderPath) : null;
    const remote = target ? readRemoteState(target) : null;
    return {
      enabled: Boolean(row.enabled),
      folderPath,
      suggestedFolderPath: findCloudFolderPath(),
      folderCandidates: listCloudFolderCandidates(),
      folderAvailable: folderPath ? isUsableFolder(folderPath) : false,
      lastSyncedAt: row.last_synced_at,
      lastError: row.last_error,
      passphraseAvailable:
        decryptPassphrase(safeStorage, row.passphrase_encrypted) !== null,
      hasRemote: Boolean(target && fs.existsSync(target)),
      remoteCreatedAt: remote?.createdAt || null,
      conflict: isRemoteNewer(remote, row.last_synced_at),
      syncing: running,
    };
  }

  async function uploadSnapshot({ folderPath, passphrase, overwrite }) {
    if (!isUsableFolder(folderPath))
      fail("The cloud sync folder is not available.");
    // Create the sync folder before snapshotting so the temporary snapshot
    // file (written inside it) never fails with ENOENT on the first run.
    fs.mkdirSync(syncFolderFor(folderPath), { recursive: true });
    const target = syncFilePath(folderPath);
    const remoteExists = fs.existsSync(target);
    if (!overwrite) {
      const row = settings();
      const remote = readRemoteState(target);
      if (remoteExists && !remote)
        fail(
          "The remote sync file could not be read. Choose a different folder or restore the file manually.",
        );
      if (isRemoteNewer(remote, row.last_synced_at))
        return {
          uploaded: false,
          conflict: true,
          remoteCreatedAt: remote?.createdAt || null,
        };
    }

    const snapshotPath = temporaryPath();
    try {
      // Snapshot in the system temp directory so OneDrive never sees a
      // partially written temporary file, then encrypt exactly like an
      // export and write atomically inside the sync folder.
      await writeSnapshot(database, snapshotPath, true);
      removeSyncSettingsFromSnapshot(snapshotPath);
      const databaseBytes = fs.readFileSync(snapshotPath);
      const contents = JSON.stringify(encodeBackup(databaseBytes, passphrase));
      fs.mkdirSync(syncFolderFor(folderPath), { recursive: true });
      const temporaryFile = `${target}.${crypto.randomUUID()}.tmp`;
      fs.writeFileSync(temporaryFile, contents, { flag: "wx" });
      fs.renameSync(temporaryFile, target);
      return {
        uploaded: true,
        syncedAt: new Date().toISOString(),
        remoteCreatedAt: JSON.parse(contents).createdAt,
      };
    } finally {
      removeDatabaseFiles(snapshotPath);
    }
  }

  async function performSync({ passphrase, folderPath, overwrite = false }) {
    if (running) fail("A sync is already in progress.");
    running = true;
    try {
      const result = await uploadSnapshot({
        folderPath,
        passphrase,
        overwrite,
      });
      if (result.uploaded) {
        database
          .prepare(
            "UPDATE sync_settings SET last_synced_at = ?, last_error = NULL WHERE id = 1",
          )
          .run(result.syncedAt);
      }
      return result;
    } catch (error) {
      persistError(error.message);
      throw error;
    } finally {
      running = false;
    }
  }

  function storedPassphrase() {
    const row = settings();
    const passphrase = decryptPassphrase(safeStorage, row.passphrase_encrypted);
    if (passphrase === null)
      fail(
        "The sync passphrase could not be decrypted on this device. Enter it again to re-enable sync.",
      );
    return passphrase;
  }

  async function getStatus() {
    return currentStatus();
  }

  async function enable(payload = {}) {
    if (!payload || typeof payload !== "object" || Array.isArray(payload))
      fail("Sync settings must be an object.");
    const passphrase = requirePassphrase(payload.passphrase);
    if (!encryptionAvailable())
      fail("Sync passphrase protection is not available on this device.");
    const requested =
      typeof payload.folderPath === "string" && payload.folderPath.trim()
        ? payload.folderPath.trim()
        : null;
    const folderPath = requested || findCloudFolderPath();
    if (!folderPath)
      fail("No cloud folder was detected on this device. Choose one instead.");
    if (!isUsableFolder(folderPath))
      fail("The cloud sync folder is not available.");

    // Trial upload first so a bad passphrase, missing folder, or unreadable
    // remote file never leaves sync_settings in an enabled state.
    const result = await uploadSnapshot({
      folderPath,
      passphrase,
      overwrite: false,
    });
    if (!result.uploaded)
      fail(
        "A newer sync backup already exists in this folder. Restore it manually or choose Overwrite to replace it.",
      );
    database
      .prepare(
        `UPDATE sync_settings
         SET enabled = 1, folder_path = ?, passphrase_encrypted = ?,
             last_synced_at = ?, last_error = NULL
         WHERE id = 1`,
      )
      .run(
        folderPath,
        safeStorage.encryptString(passphrase),
        result.syncedAt,
      );
    startTimer();
    return currentStatus();
  }

  function disable() {
    database
      .prepare(
        "UPDATE sync_settings SET enabled = 0, last_error = NULL WHERE id = 1",
      )
      .run();
    stopTimer();
    return currentStatus();
  }

  async function syncNow(payload = {}) {
    const row = settings();
    if (!row.enabled) fail("Cloud folder sync is not enabled.");
    if (!row.folder_path) fail("Cloud folder sync has no folder configured.");
    return performSync({
      passphrase: storedPassphrase(),
      folderPath: row.folder_path,
      overwrite: payload?.overwrite === true,
    });
  }

  async function runScheduledSync() {
    if (running) return;
    const row = settings();
    if (!row.enabled || !row.folder_path) return;
    const passphrase = decryptPassphrase(safeStorage, row.passphrase_encrypted);
    if (passphrase === null) {
      persistError(
        "The sync passphrase could not be decrypted on this device. Enter it again to re-enable sync.",
      );
      return;
    }
    try {
      await performSync({ passphrase, folderPath: row.folder_path });
    } catch {
      // performSync already persisted the error for the Settings UI.
    }
  }

  function startTimer() {
    stopTimer();
    timer = setInterval(() => {
      void runScheduledSync();
    }, SYNC_INTERVAL_MS);
    timer.unref?.();
  }

  function stopTimer() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  function start() {
    if (settings().enabled) startTimer();
  }

  return { getStatus, enable, disable, syncNow, start, stop: stopTimer };
}

module.exports = {
  SYNC_INTERVAL_MS,
  createSyncService,
  decryptPassphrase,
  openSyncSettings,
  readRemoteState,
  readSyncSettings,
};