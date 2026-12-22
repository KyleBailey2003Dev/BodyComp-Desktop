const fs = require("node:fs");
const {
  decodeBackup,
  encodeBackup,
  requirePassphrase,
  temporaryPath,
  validateDatabase,
  writeSnapshot,
} = require("./backup");
const { findOneDrivePath, isUsableFolder, syncFilePath, syncFolderFor } = require("./onedrive");
const { migrateDatabase, openRawDatabase } = require("./database");

const SYNC_INTERVAL_MS = 30 * 1000;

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