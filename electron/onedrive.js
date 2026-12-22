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

function candidates() {
  const home = os.homedir();
  const list = [
    process.env.OneDrive,
    process.env.OneDriveCommercial,
    process.env.OneDriveConsumer,
    registryPersonalPath(),
    path.join(home, "OneDrive"),
    path.join(home, "OneDrive - Personal"),
  ].filter(Boolean);
  return [...new Set(list)];
}

function findOneDrivePath() {
  for (const candidate of candidates()) {
    if (isUsableFolder(candidate)) return candidate;
  }
  return null;
}

function syncFolderFor(folderPath) {
  return path.join(folderPath, SYNC_FOLDER_NAME);
}

function syncFilePath(folderPath) {
  return path.join(syncFolderFor(folderPath), SYNC_FILE_NAME);
}

module.exports = {
  SYNC_FILE_NAME,
  SYNC_FOLDER_NAME,
  findOneDrivePath,
  isUsableFolder,
  syncFilePath,
  syncFolderFor,
};