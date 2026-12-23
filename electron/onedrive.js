const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const SYNC_FOLDER_NAME = "Body Forge";
const SYNC_FILE_NAME = "bodyforge-sync.bodycomp";

function isUsableFolder(folderPath) {
  if (typeof folderPath !== "string" || !folderPath.trim()) return false;
  try {
    if (!fs.existsSync(folderPath)) return false;
    if (!fs.statSync(folderPath).isDirectory()) return false;
    fs.accessSync(folderPath, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

function registryPersonalPath() {
  if (process.platform !== "win32") return null;
  try {
    const output = execFileSync(
      "reg.exe",
      [
        "query",
        "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders",
        "/v",
        "Personal",
      ],
      { encoding: "utf8", timeout: 5000, windowsHide: true },
    );
    const match = output.match(/Personal\s+REG_(?:SZ|EXPAND_SZ)\s+(.+)/i);
    if (!match) return null;
    return match[1]
      .trim()
      .replace(/^"|"$/g, "")
      .replace(/^%([^%]+)%$/, (_all, variable) => process.env[variable] || "");
  } catch {
    return null;
  }
}

// Ordered provider-aware detection: OneDrive first (existing behavior), then
// Dropbox, Google Drive, and iCloud Drive. Duplicates are removed while the
// provider order is preserved; unusable entries are skipped by the gate.
function cloudFolderCandidates() {
  const home = os.homedir();
  const entries = [
    { provider: "OneDrive", path: process.env.OneDrive },
    { provider: "OneDrive", path: process.env.OneDriveCommercial },
    { provider: "OneDrive", path: process.env.OneDriveConsumer },
    { provider: "OneDrive", path: registryPersonalPath() },
    { provider: "OneDrive", path: path.join(home, "OneDrive") },
    { provider: "OneDrive", path: path.join(home, "OneDrive - Personal") },
    { provider: "Dropbox", path: process.env.DROPBOX },
    { provider: "Dropbox", path: process.env.DropboxPath },
    { provider: "Dropbox", path: path.join(home, "Dropbox") },
    { provider: "Google Drive", path: path.join(home, "Google Drive") },
    { provider: "iCloud", path: path.join(home, "iCloudDrive") },
  ];
  const seen = new Set();
  const list = [];
  for (const entry of entries) {
    if (!entry.path || typeof entry.path !== "string") continue;
    if (seen.has(entry.path)) continue;
    seen.add(entry.path);
    list.push(entry);
  }
  return list;
}

function listCloudFolderCandidates() {
  return cloudFolderCandidates().map((entry) => ({
    provider: entry.provider,
    path: entry.path,
    available: isUsableFolder(entry.path),
  }));
}

function findCloudFolderPath() {
  for (const entry of cloudFolderCandidates()) {
    if (isUsableFolder(entry.path)) return entry.path;
  }
  return null;
}

// Backwards-compatible alias — the module previously only knew OneDrive.
const findOneDrivePath = findCloudFolderPath;

function syncFolderFor(folderPath) {
  return path.join(folderPath, SYNC_FOLDER_NAME);
}

function syncFilePath(folderPath) {
  return path.join(syncFolderFor(folderPath), SYNC_FILE_NAME);
}

module.exports = {
  SYNC_FILE_NAME,
  SYNC_FOLDER_NAME,
  findCloudFolderPath,
  findOneDrivePath,
  isUsableFolder,
  listCloudFolderCandidates,
  syncFilePath,
  syncFolderFor,
};