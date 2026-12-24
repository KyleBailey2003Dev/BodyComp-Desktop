const crypto = require("node:crypto");
const fs = require("node:fs");
const {
  applySnapshotContents,
  decodeBackup,
  encodeBackup,
  removeDatabaseFiles,
  requirePassphrase,
  temporaryPath,
  writeSafetySnapshot,
  writeSnapshot,
} = require("./backup");
const {
  cloudRootFor,
  findCloudFolderPath,
  findPointerTarget,
  isUsableFolder,
  listCloudFolderCandidates,
  readSyncPointer,
  syncFilePath,
  syncFolderFor,
  writeSyncPointer,
} = require("./onedrive");
const { openRawDatabase } = require("./database");

// Cloud folder sync policy (documented in README.md and STORE_DEPLOYMENT.md):
// - The folder a device syncs to is the single canonical location for all
//   devices. When sync is enabled, Body Forge uploads an encrypted snapshot of
//   the active profile's database to a "Body Forge" folder inside that folder
//   (OneDrive, Dropbox, Google Drive, iCloud, or a folder the user picks),
//   using the same .bodycomp format as manual exports.
// - When the picked folder is inside a detected cloud root, the app also
//   writes a plaintext location pointer ("<root>\Body Forge Sync\
//   location.json") recording the folder path relative to the root. Other
//   devices read that pointer, resolve the same folder on their own machine,
//   and — with the sync passphrase — join the existing backup instead of
//   creating a second data location.
// - Enabling sync with no folder picked adopts the pointer target (joining
//   when a backup exists there) and otherwise falls back to the first
//   detected cloud folder. A newer remote at an explicitly picked folder is
//   joined with the supplied passphrase rather than rejected.
// - Automatic pull applies a remote snapshot newer than this device's last
//   sync only while this device has no unsynced local changes, and only after
//   the live database is migrated, validated, and snapshotted for safety. It
//   is on by default (one-time migration; users who untick keep their choice).
//   If a newer remote exists and this device has local changes, sync skips
//   the upload and reports the conflict; the user decides whether to restore
//   or explicitly overwrite it.
// - The sync passphrase is stored encrypted with Electron safeStorage (DPAPI)
//   and is never exposed to the renderer. Snapshots uploaded to the cloud
//   folder have the local sync_settings row removed, so the encrypted
//   passphrase blob and the per-device flags never leave this machine. The
//   location pointer file carries paths only — never data or secrets.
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
    last_error TEXT,
    local_dirty INTEGER NOT NULL DEFAULT 0,
    auto_apply INTEGER NOT NULL DEFAULT 0
  );
  INSERT OR IGNORE INTO sync_settings (id, enabled) VALUES (1, 0);`);
  // Live databases created before the flag columns existed do not pick up
  // CREATE TABLE changes, so add each missing column explicitly.
  const columns = new Set(
    registry
      .prepare("PRAGMA table_info(sync_settings)")
      .all()
      .map((column) => column.name),
  );
  if (!columns.has("local_dirty"))
    registry.exec(
      "ALTER TABLE sync_settings ADD COLUMN local_dirty INTEGER NOT NULL DEFAULT 0",
    );
  if (!columns.has("auto_apply"))
    registry.exec(
      "ALTER TABLE sync_settings ADD COLUMN auto_apply INTEGER NOT NULL DEFAULT 0",
    );
  if (!columns.has("auto_apply_migrated"))
    registry.exec(
      "ALTER TABLE sync_settings ADD COLUMN auto_apply_migrated INTEGER NOT NULL DEFAULT 0",
    );
  // One-time migration: automatic pull now defaults ON so a second device
  // automatically picks up the first device's data. Rows that have already
  // been migrated (including users who later untick the box) are untouched.
  registry
    .prepare(
      `UPDATE sync_settings
       SET auto_apply = 1, auto_apply_migrated = 1
       WHERE id = 1 AND auto_apply_migrated = 0`,
    )
    .run();
}

function readSyncSettings(registry) {
  return registry.prepare("SELECT * FROM sync_settings WHERE id = 1").get();
}

function decryptPassphrase(safeStorage, blob) {
  if (!blob || !safeStorage?.isEncryptionAvailable()) return null;
  try {
    // node:sqlite returns BLOB columns as Uint8Array, but safeStorage's
    // contract is decryptString(encrypted: Buffer). Normalize before the
    // call so production (Electron safeStorage) and tests agree.
    return safeStorage.decryptString(
      Buffer.isBuffer(blob) ? blob : Buffer.from(blob),
    );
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

// Reads the remote file's manifest (profile id, display name, updatedAt)
// without the sync passphrase — the manifest rides along as plaintext JSON
// next to the encrypted database payload.
function readRemoteManifest(targetPath) {
  if (!fs.existsSync(targetPath)) return null;
  try {
    const contents = JSON.parse(fs.readFileSync(targetPath, "utf8"));
    if (typeof contents?.createdAt !== "string") return null;
    return {
      createdAt: contents.createdAt,
      manifest: contents.manifest ?? null,
    };
  } catch {
    return null;
  }
}

// Scans every detected cloud folder for a synced Body Forge file and reports
// what it contains. Used by the sign-in screen, which runs before any
// profile is open. Cloud roots that carry a location pointer are resolved
// through it, so backups stored in custom subfolders are found too.
function listCloudManifests() {
  const found = [];
  const seen = new Set();
  for (const candidate of listCloudFolderCandidates()) {
    if (!candidate.available) continue;
    const pointer = readSyncPointer(candidate.path);
    const folderPath = pointer?.folderPath || candidate.path;
    const target = syncFilePath(folderPath);
    if (seen.has(target)) continue;
    seen.add(target);
    const remote = readRemoteManifest(target);
    if (!remote) continue;
    found.push({
      provider: candidate.provider,
      folderPath,
      createdAt: remote.createdAt,
      manifest: remote.manifest,
    });
  }
  return found;
}

// Plaintext manifest attached to uploads so other devices (and the sign-in
// screen) can identify a synced backup without the passphrase.
function profileManifest(database) {
  try {
    const profile = database
      .prepare(
        `SELECT p.id, p.display_name AS displayName
         FROM profiles p JOIN app_state a ON a.active_profile_id = p.id
         WHERE a.id = 1`,
      )
      .get();
    if (!profile) return null;
    return { profileId: profile.id, displayName: profile.displayName };
  } catch {
    return null;
  }
}

function createSyncService({ database, safeStorage, databasePath }) {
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
    const pointer = findPointerTarget();
    return {
      enabled: Boolean(row.enabled),
      folderPath,
      syncFile: target,
      suggestedFolderPath: findCloudFolderPath(),
      folderCandidates: listCloudFolderCandidates(),
      folderAvailable: folderPath ? isUsableFolder(folderPath) : false,
      pointer: pointer
        ? {
            provider: pointer.provider,
            folderPath: pointer.folderPath,
            relativePath: pointer.relativePath,
            updatedAt: pointer.updatedAt,
          }
        : null,
      pointerAvailable: folderPath ? cloudRootFor(folderPath) !== null : false,
      lastSyncedAt: row.last_synced_at,
      lastError: row.last_error,
      autoApply: Boolean(row.auto_apply),
      localDirty: Boolean(row.local_dirty),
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
      // Snapshot in the system temp directory so the cloud provider never
      // sees a partially written temporary file, then encrypt exactly like
      // an export and write atomically inside the sync folder.
      await writeSnapshot(database, snapshotPath, true);
      removeSyncSettingsFromSnapshot(snapshotPath);
      const databaseBytes = fs.readFileSync(snapshotPath);
      const backup = encodeBackup(databaseBytes, passphrase);
      const manifest = profileManifest(database);
      if (manifest)
        backup.manifest = { ...manifest, updatedAt: backup.createdAt };
      const contents = JSON.stringify(backup);
      fs.mkdirSync(syncFolderFor(folderPath), { recursive: true });
      const temporaryFile = `${target}.${crypto.randomUUID()}.tmp`;
      fs.writeFileSync(temporaryFile, contents, { flag: "wx" });
      fs.renameSync(temporaryFile, target);
      return {
        uploaded: true,
        syncedAt: new Date().toISOString(),
        remoteCreatedAt: backup.createdAt,
      };
    } finally {
      removeDatabaseFiles(snapshotPath);
    }
  }

  // Uploads and applies both run under the same `running` mutex. Callers
  // that already hold the lock use the inner functions.
  async function performSyncLocked({ passphrase, folderPath, overwrite }) {
    const result = await uploadSnapshot({
      folderPath,
      passphrase,
      overwrite,
    });
    if (result.uploaded) {
      database
        .prepare(
          `UPDATE sync_settings
           SET last_synced_at = ?, last_error = NULL, local_dirty = 0
           WHERE id = 1`,
        )
        .run(result.syncedAt);
    }
    return result;
  }

  async function performSync(args) {
    if (running) fail("A sync is already in progress.");
    running = true;
    try {
      return await performSyncLocked(args);
    } catch (error) {
      persistError(error.message);
      throw error;
    } finally {
      running = false;
    }
  }

  // Applies decoded remote database bytes: safety snapshot first, then the
  // same migrate/validate/copy pipeline used by manual restores. sync_settings
  // itself survives the copy (it is not part of the snapshot table list), so
  // only the flag and timestamp need updating.
  async function applyRemoteBytes({ databaseBytes, remoteCreatedAt }) {
    const sourcePath = temporaryPath();
    try {
      fs.writeFileSync(sourcePath, databaseBytes, { flag: "wx" });
      await writeSafetySnapshot(database, databasePath, "before-sync-");
      applySnapshotContents(database, sourcePath);
      database
        .prepare(
          `UPDATE sync_settings
           SET last_synced_at = ?, last_error = NULL, local_dirty = 0
           WHERE id = 1`,
        )
        .run(remoteCreatedAt);
    } finally {
      removeDatabaseFiles(sourcePath);
    }
  }

  // Applies a newer remote snapshot when the user opted in and this device
  // has no unsynced local changes. Returns true when data was applied.
  async function applyRemoteSnapshot({ passphrase, folderPath }) {
    const row = settings();
    if (!row.auto_apply || row.local_dirty) return false;
    const remote = readRemoteState(syncFilePath(folderPath));
    if (!isRemoteNewer(remote, row.last_synced_at)) return false;

    let contents;
    try {
      contents = fs.readFileSync(syncFilePath(folderPath), "utf8");
    } catch {
      // Unreadable remote file: leave the conflict to the manual UI.
      return false;
    }
    let databaseBytes;
    try {
      databaseBytes = decodeBackup(contents, passphrase);
    } catch (error) {
      persistError(
        `The newer cloud backup could not be applied automatically: ${error.message}`,
      );
      return false;
    }
    await applyRemoteBytes({
      databaseBytes,
      remoteCreatedAt: remote.createdAt,
    });
    return true;
  }

  // Records the location pointer for the configured folder so other devices
  // can discover it. A folder outside every detected cloud root simply gets
  // no pointer; sync still works there and other devices must pick it.
  function maintainSyncPointer(folderPath) {
    const rootInfo = cloudRootFor(folderPath);
    if (!rootInfo) return;
    try {
      writeSyncPointer(rootInfo.root, folderPath, rootInfo.provider);
    } catch {}
  }

  // The stored absolute path can go stale when the cloud root moves or the
  // drive letter changes. The location pointer records the folder relative
  // to the cloud root, so re-discover it instead of failing.
  function resolveConfiguredFolder(row) {
    if (row.folder_path && isUsableFolder(row.folder_path))
      return row.folder_path;
    const pointer = findPointerTarget();
    if (pointer && isUsableFolder(pointer.folderPath)) {
      database
        .prepare("UPDATE sync_settings SET folder_path = ? WHERE id = 1")
        .run(pointer.folderPath);
      return pointer.folderPath;
    }
    return row.folder_path;
  }

  async function setAutoApply(payload = {}) {
    if (typeof payload?.enabled !== "boolean")
      fail("Automatic apply must be true or false.");
    database
      .prepare("UPDATE sync_settings SET auto_apply = ? WHERE id = 1")
      .run(payload.enabled ? 1 : 0);
    return currentStatus();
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

  // Persists the enabled state after a successful trial upload or join, then
  // records the location pointer and starts the scheduled sync timer.
  async function finalizeEnable({ folderPath, passphrase, syncedAt, joined }) {
    database
      .prepare(
        `UPDATE sync_settings
         SET enabled = 1, folder_path = ?, passphrase_encrypted = ?,
             last_synced_at = ?, last_error = NULL
         WHERE id = 1`,
      )
      .run(folderPath, safeStorage.encryptString(passphrase), syncedAt);
    maintainSyncPointer(folderPath);
    startTimer();
    const status = currentStatus();
    return joined ? { ...status, joined: true } : status;
  }

  // Joins an existing remote backup (created by another device): decodes it
  // with the supplied passphrase — which proves the passphrase matches — and
  // applies it through the same safety-snapshot pipeline as a scheduled pull.
  async function joinRemote({ folderPath, passphrase }) {
    const target = syncFilePath(folderPath);
    const remote = readRemoteState(target);
    if (!remote) fail("No sync backup was found at the discovered location.");
    let contents;
    try {
      contents = fs.readFileSync(target, "utf8");
    } catch {
      fail("The sync backup at the discovered location could not be read.");
    }
    let databaseBytes;
    try {
      databaseBytes = decodeBackup(contents, passphrase);
    } catch {
      fail(
        "This folder already contains a sync backup from another device. Enter the passphrase used on that device.",
      );
    }
    await applyRemoteBytes({
      databaseBytes,
      remoteCreatedAt: remote.createdAt,
    });
    return finalizeEnable({
      folderPath,
      passphrase,
      syncedAt: remote.createdAt,
      joined: true,
    });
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

    // Resolution order: an explicitly picked folder wins; otherwise adopt the
    // location pointer written by the device that first enabled sync, so a
    // laptop joins the same backup without picking anything. With no pointer
    // anywhere, fall back to the first detected cloud folder (fresh setup).
    let folderPath = requested;
    let fromPointer = false;
    if (!requested) {
      const pointer = findPointerTarget();
      if (pointer && isUsableFolder(pointer.folderPath)) {
        folderPath = pointer.folderPath;
        fromPointer = true;
      }
    }
    if (!folderPath) folderPath = findCloudFolderPath();
    if (!folderPath)
      fail("No cloud folder was detected on this device. Choose one instead.");
    if (!isUsableFolder(folderPath))
      fail("The cloud sync folder is not available.");

    // Adopted pointer target with an existing backup: join it directly.
    if (fromPointer && readRemoteState(syncFilePath(folderPath)))
      return joinRemote({ folderPath, passphrase });

    // Trial upload first so a bad passphrase, missing folder, or unreadable
    // remote file never leaves sync_settings in an enabled state.
    const result = await uploadSnapshot({
      folderPath,
      passphrase,
      overwrite: false,
    });
    if (!result.uploaded) {
      // A newer remote exists (another device got here first, or the picked
      // folder is shared). Try to join it with the supplied passphrase; the
      // previous rejection message remains the fallback.
      try {
        return await joinRemote({ folderPath, passphrase });
      } catch {
        fail(
          "A newer sync backup already exists in this folder. Restore it manually or choose Overwrite to replace it.",
        );
      }
    }
    return finalizeEnable({
      folderPath,
      passphrase,
      syncedAt: result.syncedAt,
      joined: false,
    });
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
    // Re-resolve through the location pointer when the stored absolute path
    // has gone stale (moved cloud root, changed drive letter).
    const folderPath = resolveConfiguredFolder(row);
    if (!folderPath) fail("Cloud folder sync has no folder configured.");
    return performSync({
      passphrase: storedPassphrase(),
      folderPath,
      overwrite: payload?.overwrite === true,
    });
  }

  async function runScheduledSync() {
    if (running) return;
    running = true;
    try {
      const row = settings();
      if (!row.enabled) return;
      // A stale stored path (moved cloud root) is re-resolved through the
      // location pointer before anything else runs.
      const folderPath = resolveConfiguredFolder(row);
      if (!folderPath) return;
      const passphrase = decryptPassphrase(safeStorage, row.passphrase_encrypted);
      if (passphrase === null) {
        persistError(
          "The sync passphrase could not be decrypted on this device. Enter it again to re-enable sync.",
        );
        return;
      }
      // Automatic pull (opt-in, clean device only) runs before the upload.
      // When it applies, local data now equals the remote file, so the
      // upload step for this cycle is skipped.
      const applied = await applyRemoteSnapshot({
        passphrase,
        folderPath,
      });
      if (applied) return;
      await performSyncLocked({
        passphrase,
        folderPath,
        overwrite: false,
      });
    } catch (error) {
      // performSyncLocked already persisted its error; this covers failures
      // raised by the automatic-apply pipeline itself.
      persistError(
        error?.message || "The scheduled sync failed. Try Sync now.",
      );
    } finally {
      running = false;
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

  return {
    getStatus,
    enable,
    disable,
    syncNow,
    setAutoApply,
    // Exposed for tests; never wired to IPC.
    runScheduledSync,
    start,
    stop: stopTimer,
  };
}

module.exports = {
  SYNC_INTERVAL_MS,
  createSyncService,
  decryptPassphrase,
  listCloudManifests,
  openSyncSettings,
  readRemoteManifest,
  readRemoteState,
  readSyncSettings,
};