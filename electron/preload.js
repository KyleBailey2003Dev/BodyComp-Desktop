const { contextBridge, ipcRenderer } = require("electron");

const allowedMethods = new Set([
  "profiles:list",
  "profiles:create",
  "profiles:select",
  "profiles:rename",
  "profiles:delete",
  "profiles:current",
  "profile:update",
  "profile:update-avatar",
  "recovery:get",
  "progression:list",
  "bodyweight:list",
  "bodyweight:create",
  "bodyweight:update",
  "bodyweight:delete",
  "exercises:list",
  "exercises:create",
  "custom-exercises:list",
  "custom-exercises:update",
  "custom-exercises:delete",
  "muscle-groups:list",
  "workouts:create",
  "workouts:list",
  "workouts:update",
  "workouts:update-timestamp",
  "workouts:delete",
  "settings:get",
  "settings:update",
  "routines:get",
  "routines:save",
  "backup:export",
  "backup:restore",
  "sync:status",
  "sync:enable",
  "sync:disable",
  "sync:sync-now",
  "sync:choose-folder",
  "sync:set-auto-apply",
  "sync:list-cloud-profiles",
]);

contextBridge.exposeInMainWorld("bodyCompDesktop", {
  invoke(method, ...args) {
    if (!allowedMethods.has(method)) {
      return Promise.reject(new Error("Unsupported application operation."));
    }
    return ipcRenderer.invoke("bodycomp:invoke", method, args);
  },
});
