(() => {
  const passphrase = document.querySelector("#backupPassphrase");
  const confirmation = document.querySelector("#backupPassphraseConfirm");
  const status = document.querySelector("#backupStatus");
  const exportButton = document.querySelector("#exportBackup");
  const restoreButton = document.querySelector("#restoreBackup");

  function setStatus(message, kind = "") {
    status.textContent = message;
    status.className = `form-status${kind ? ` ${kind}` : ""}`;
  }

  function setBusy(busy) {
    exportButton.disabled = busy;
    restoreButton.disabled = busy;
  }

  exportButton.addEventListener("click", async () => {
    if (!passphrase.reportValidity()) return;
    if (passphrase.value !== confirmation.value) {
      confirmation.setCustomValidity("Passphrases do not match.");
      confirmation.reportValidity();
      confirmation.setCustomValidity("");
      return;
    }
    setBusy(true);
    setStatus("Creating encrypted snapshot...");
    try {
      const result = await window.MuscleRecoveryApi.exportBackup({
        passphrase: passphrase.value,
      });
      setStatus(
        result.canceled
          ? "Backup export canceled."
          : `Encrypted backup saved to ${result.filePath}.`,
        result.canceled ? "" : "success",
      );
    } catch (error) {
      setStatus(error.message || "Unable to export backup.", "error");
    } finally {
      passphrase.value = "";
      confirmation.value = "";
      setBusy(false);
    }
  });

  restoreButton.addEventListener("click", async () => {
    if (!passphrase.reportValidity()) return;
    setBusy(true);
    setStatus("Validating backup...");
    try {
      const result = await window.MuscleRecoveryApi.restoreBackup({
        passphrase: passphrase.value,
      });
      if (result.restored) {
        setStatus("Data restored. Sign in to a restored profile.", "success");
        window.setTimeout(() => window.location.assign("auth.html"), 800);
      } else {
        setStatus("Restore canceled.");
      }
    } catch (error) {
      setStatus(error.message || "Unable to restore backup.", "error");
    } finally {
      passphrase.value = "";
      confirmation.value = "";
      setBusy(false);
    }
  });
})();

(() => {
  const folderLine = document.querySelector("#syncFolder");
  const candidatesSelect = document.querySelector("#syncFolderCandidates");
  const chooseFolderButton = document.querySelector("#syncChooseFolder");
  const passphraseLabel = document.querySelector("#syncPassphraseLabel");
  const passphrase = document.querySelector("#syncPassphrase");
  const toggleButton = document.querySelector("#syncToggle");
  const syncButton = document.querySelector("#syncNow");
  const overwriteBox = document.querySelector("#syncOverwrite");
  const autoApplyBox = document.querySelector("#syncAutoApply");
  const status = document.querySelector("#syncStatus");
  let currentState = null;
  // Folder the user picked explicitly (dialog or dropdown); passed to
  // enableSync as folderPath. Cleared once sync is (re-)enabled.
  let pendingFolder = null;

  function setStatus(message, kind = "") {
    status.textContent = message;
    status.className = `form-status${kind ? ` ${kind}` : ""}`;
  }

  function setBusy(busy) {
    toggleButton.disabled = busy;
    chooseFolderButton.disabled = busy;
    syncButton.disabled = busy || !currentState?.enabled;
    autoApplyBox.disabled = busy || !currentState?.enabled;
  }

  function renderCandidates(state) {
    const candidates = Array.isArray(state?.folderCandidates)
      ? state.folderCandidates
      : [];
    candidatesSelect.replaceChildren();
    const autoOption = document.createElement("option");
    autoOption.value = "";
    autoOption.textContent = "Auto-detect";
    candidatesSelect.append(autoOption);
    for (const candidate of candidates) {
      const option = document.createElement("option");
      option.value = candidate.path;
      option.textContent = candidate.available
        ? `${candidate.provider} — ${candidate.path}`
        : `${candidate.provider} — ${candidate.path} (not available)`;
      if (pendingFolder === candidate.path) option.selected = true;
      candidatesSelect.append(option);
    }
  }

  function render(state) {
    currentState = state;
    const folder = pendingFolder || state.folderPath || state.suggestedFolderPath;
    const lines = [];
    if (state.syncFile) lines.push(`Sync file: ${state.syncFile}`);
    if (folder) lines.push(`Sync folder: ${folder}`);
    else
      lines.push(
        "No cloud folder was detected on this device. Choose a folder to continue.",
      );
    if (state.enabled) {
      lines.push(
        state.pointerAvailable
          ? "Other devices find this folder automatically — enable sync there with the same passphrase."
          : "This folder is not inside a detected cloud folder, so other devices must pick it manually.",
      );
    }
    folderLine.textContent = lines.join(" ");
    renderCandidates(state);
    toggleButton.textContent = state.enabled
      ? "Disable sync"
      : "Enable sync";
    passphraseLabel.textContent = state.enabled
      ? "New sync passphrase (leave empty to keep the current one)"
      : "Sync passphrase — enter the same one on other devices to join this backup";
    syncButton.disabled = !state.enabled;
    autoApplyBox.checked = Boolean(state.autoApply);
    autoApplyBox.disabled = !state.enabled;
    if (state.lastError) {
      setStatus(state.lastError, "error");
    } else if (state.conflict && state.enabled) {
      setStatus(
        `A newer sync backup exists in the folder (${state.remoteCreatedAt}). Restore it from Encrypted backup, or select Overwrite to replace it.`,
        "error",
      );
    } else if (state.enabled) {
      setStatus(
        state.lastSyncedAt
          ? `Sync is on. Last upload: ${state.lastSyncedAt}.`
          : "Sync is on.",
        "success",
      );
    } else {
      setStatus("");
    }
  }

  async function refresh() {
    try {
      render(await window.MuscleRecoveryApi.getSyncStatus());
    } catch (error) {
      setStatus(error.message || "Unable to read sync status.", "error");
    }
  }

  toggleButton.addEventListener("click", async () => {
    if (currentState?.enabled) {
      setBusy(true);
      try {
        render(await window.MuscleRecoveryApi.disableSync());
        setStatus("Cloud folder sync is off.");
      } catch (error) {
        setStatus(error.message || "Unable to disable sync.", "error");
      } finally {
        setBusy(false);
      }
      return;
    }
    if (!passphrase.reportValidity()) return;
    setBusy(true);
    setStatus("Enabling cloud sync...");
    try {
      const result = await window.MuscleRecoveryApi.enableSync({
        passphrase: passphrase.value,
        folderPath: pendingFolder || undefined,
      });
      pendingFolder = null;
      render(result);
      if (result.joined) {
        setStatus(
          "Joined the cloud backup from your other device. Sign in to continue.",
          "success",
        );
        window.setTimeout(() => window.location.assign("auth.html"), 800);
      } else {
        setStatus("Cloud folder sync is on.", "success");
      }
    } catch (error) {
      setStatus(error.message || "Unable to enable sync.", "error");
    } finally {
      passphrase.value = "";
      setBusy(false);
    }
  });

  candidatesSelect.addEventListener("change", () => {
    pendingFolder = candidatesSelect.value || null;
    render(currentState || {});
  });

  autoApplyBox.addEventListener("change", async () => {
    setBusy(true);
    try {
      render(
        await window.MuscleRecoveryApi.setSyncAutoApply(autoApplyBox.checked),
      );
    } catch (error) {
      autoApplyBox.checked = !autoApplyBox.checked;
      setStatus(error.message || "Unable to update automatic apply.", "error");
    } finally {
      setBusy(false);
    }
  });

  chooseFolderButton.addEventListener("click", async () => {
    setBusy(true);
    try {
      const result = await window.MuscleRecoveryApi.chooseSyncFolder();
      if (!result.canceled && result.folderPath) {
        pendingFolder = result.folderPath;
        candidatesSelect.value = "";
        render(currentState || {});
      }
    } catch (error) {
      setStatus(error.message || "Unable to choose a folder.", "error");
    } finally {
      setBusy(false);
    }
  });

  syncButton.addEventListener("click", async () => {
    setBusy(true);
    setStatus("Uploading encrypted snapshot...");
    try {
      const result = await window.MuscleRecoveryApi.syncNow({
        overwrite: overwriteBox.checked,
      });
      await refresh();
      if (result.uploaded) {
        setStatus("Encrypted backup uploaded.", "success");
      } else {
        setStatus(
          "Upload paused: a newer backup exists in the folder. Restore it from Encrypted backup, or select Overwrite.",
          "error",
        );
      }
    } catch (error) {
      setStatus(error.message || "Unable to sync now.", "error");
    } finally {
      passphrase.value = "";
      setBusy(false);
    }
  });

  refresh();
})();
