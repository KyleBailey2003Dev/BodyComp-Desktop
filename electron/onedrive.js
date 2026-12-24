const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const SYNC_FOLDER_NAME = "Body Forge";
const SYNC_FILE_NAME = "bodyforge-sync.bodycomp";

// Location pointer: a tiny plaintext file at a fixed spot inside each cloud
// root that records where the sync folder lives, relative to that root. It
// contains paths only — never data or secrets — so another device can resolve
// the same logical folder even when absolute paths differ (different usernames
// or drive letters).
const POINTER_FOLDER_NAME = "Body Forge Sync";
const POINTER_FILE_NAME = "location.json";
const POINTER_VERSION = 1;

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

// Returns the folderPath expressed relative to root, or null when folderPath
// is not strictly inside root. Comparison is case-insensitive on win32, where
// paths like C:\Users\X\OneDrive and c:\users\X\onedrive name one folder.
function relativeIfInside(root, folderPath) {
  if (
    typeof root !== "string" || !root.trim() ||
    typeof folderPath !== "string" || !folderPath.trim()
  )
    return null;
  const resolvedRoot = path.resolve(root);
  const resolvedFolder = path.resolve(folderPath);
  const rootPrefix = resolvedRoot.replace(/[\\/]+$/, "") + path.sep;
  const compare = (value) =>
    process.platform === "win32" ? value.toLowerCase() : value;
  if (!compare(resolvedFolder).startsWith(compare(rootPrefix))) return null;
  const relative = path.relative(resolvedRoot, resolvedFolder);
  if (
    !relative ||
    path.isAbsolute(relative) ||
    relative === ".." ||
    relative.startsWith(`..${path.sep}`)
  )
    return null;
  return relative;
}

function pointerPathFor(root) {
  return path.join(root, POINTER_FOLDER_NAME, POINTER_FILE_NAME);
}

// Finds the detected cloud root (if any) that strictly contains folderPath.
function cloudRootFor(folderPath) {
  for (const entry of cloudFolderCandidates()) {
    if (!isUsableFolder(entry.path)) continue;
    const relative = relativeIfInside(entry.path, folderPath);
    if (relative !== null)
      return { provider: entry.provider, root: entry.path, relativePath: relative };
  }
  return null;
}

// Writes (or refreshes) the location pointer inside root so other devices can
// discover folderPath. Returns the pointer path, or null when folderPath is
// not inside a detected cloud root. The updatedAt stamp is informational; the
// file is left untouched when location and provider have not changed.
function writeSyncPointer(root, folderPath, provider) {
  const relative = relativeIfInside(root, folderPath);
  if (relative === null) return null;
  const target = pointerPathFor(root);
  const providerValue = typeof provider === "string" ? provider : null;
  try {
    const existing = JSON.parse(fs.readFileSync(target, "utf8"));
    if (
      existing?.version === POINTER_VERSION &&
      existing.relativePath === relative &&
      (existing.provider ?? null) === providerValue
    )
      return target;
  } catch {}
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const contents = JSON.stringify(
    {
      version: POINTER_VERSION,
      provider: providerValue,
      relativePath: relative,
      updatedAt: new Date().toISOString(),
    },
    null,
    2,
  );
  const temporaryFile = `${target}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(temporaryFile, contents, { flag: "wx" });
  fs.renameSync(temporaryFile, target);
  return target;
}

// Parses and validates a pointer file. Rejects unknown versions, absolute or
// traversing relative paths, and pointers whose resolved folder is missing or
// unusable. Returns null on any problem — callers fall back gracefully.
function readSyncPointer(root) {
  let contents;
  try {
    contents = JSON.parse(fs.readFileSync(pointerPathFor(root), "utf8"));
  } catch {
    return null;
  }
  if (contents?.version !== POINTER_VERSION) return null;
  if (typeof contents.relativePath !== "string" || !contents.relativePath.trim())
    return null;
  if (path.isAbsolute(contents.relativePath)) return null;
  const folderPath = path.resolve(root, contents.relativePath);
  if (relativeIfInside(root, folderPath) === null) return null;
  if (!isUsableFolder(folderPath)) return null;
  return {
    root,
    folderPath,
    relativePath: contents.relativePath,
    provider: typeof contents.provider === "string" ? contents.provider : null,
    updatedAt:
      typeof contents.updatedAt === "string" ? contents.updatedAt : null,
  };
}

// Scans detected cloud roots (in provider order) for a valid location pointer
// and returns its target. An optional candidate list can be passed for tests.
function findPointerTarget(candidates) {
  const list =
    Array.isArray(candidates) && candidates.length
      ? candidates
      : cloudFolderCandidates();
  for (const entry of list) {
    if (!entry?.path || !isUsableFolder(entry.path)) continue;
    const pointer = readSyncPointer(entry.path);
    if (pointer) return { ...pointer, provider: entry.provider };
  }
  return null;
}

module.exports = {
  SYNC_FILE_NAME,
  SYNC_FOLDER_NAME,
  POINTER_FILE_NAME,
  POINTER_FOLDER_NAME,
  POINTER_VERSION,
  cloudRootFor,
  findCloudFolderPath,
  findOneDrivePath,
  findPointerTarget,
  isUsableFolder,
  listCloudFolderCandidates,
  pointerPathFor,
  readSyncPointer,
  relativeIfInside,
  syncFilePath,
  syncFolderFor,
  writeSyncPointer,
};