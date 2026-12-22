(() => {
  const presetSelect = document.querySelector("#themePreset");
  const customSection = document.querySelector("#themeCustom");
  const resetColorsButton = document.querySelector("#themeResetColors");
  const status = document.querySelector("#themeStatus");
  const colorInputs = {
    "--accent": document.querySelector("#themeAccent"),
    "--bg": document.querySelector("#themeBackground"),
    "--surface": document.querySelector("#themeSurface"),
    "--text": document.querySelector("#themeText"),
    "--muscle": document.querySelector("#themeMuscle"),
  };
  let suppressChange = false;

  function setStatus(message, kind = "") {
    status.textContent = message;
    status.className = `form-status${kind ? ` ${kind}` : ""}`;
  }

  function currentTheme() {
    return window.BodyCompTheme.current();
  }

  function render(theme) {
    suppressChange = true;
    presetSelect.value = theme.preset;
    customSection.hidden = theme.preset === "slate";
    const custom = theme.custom || {};
    for (const [name, input] of Object.entries(colorInputs)) {
      input.value = /^#[0-9a-f]{6}$/i.test(custom[name] || "")
        ? custom[name]
        : "";
    }
    suppressChange = false;
  }

  function persist() {
    const theme = currentTheme();
    window.MuscleRecoveryApi.updateSettings({ theme })
      .then(() => setStatus("Theme saved.", "success"))
      .catch((error) =>
        setStatus(error.message || "Unable to save theme.", "error"),
      );
  }

  function handleThemeChange() {
    if (suppressChange) return;
    const theme = currentTheme();
    const custom = {};
    for (const [name, input] of Object.entries(colorInputs)) {
      if (/^#[0-9a-f]{6}$/i.test(input.value)) custom[name] = input.value;
    }
    window.BodyCompTheme.save({ preset: theme.preset, custom });
    render(window.BodyCompTheme.current());
    persist();
  }

  for (const [key, preset] of Object.entries(window.BodyCompTheme.presets)) {
    const option = document.createElement("option");
    option.value = key;
    option.textContent = preset.label;
    presetSelect.append(option);
  }

  presetSelect.addEventListener("change", () => {
    const theme = currentTheme();
    window.BodyCompTheme.save({
      preset: presetSelect.value,
      custom: theme.custom,
    });
    handleThemeChange();
  });

  for (const input of Object.values(colorInputs)) {
    input.addEventListener("input", handleThemeChange);
  }

  resetColorsButton.addEventListener("click", () => {
    const theme = currentTheme();
    window.BodyCompTheme.save({ preset: theme.preset, custom: null });
    render(window.BodyCompTheme.current());
    persist();
  });

  window.MuscleRecoveryApi.getSettings()
    .then((settings) => {
      if (settings?.theme) {
        window.BodyCompTheme.save(settings.theme);
      }
      render(window.BodyCompTheme.current());
    })
    .catch((error) => {
      render(window.BodyCompTheme.current());
      setStatus(error.message || "Unable to load saved theme.", "error");
    });
})();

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
  const passphraseLabel = document.querySelector("#syncPassphraseLabel");
  const passphrase = document.querySelector("#syncPassphrase");
  const toggleButton = document.querySelector("#syncToggle");
  const syncButton = document.querySelector("#syncNow");
  const overwriteBox = document.querySelector("#syncOverwrite");
  const status = document.querySelector("#syncStatus");
  let currentState = null;

  function setStatus(message, kind = "") {
    status.textContent = message;
    status.className = `form-status${kind ? ` ${kind}` : ""}`;
  }

  function setBusy(busy) {
    toggleButton.disabled = busy;
    syncButton.disabled = busy || !currentState?.enabled;
  }

  function render(state) {
    currentState = state;
    const folder = state.folderPath || state.suggestedFolderPath;
    folderLine.textContent = folder
      ? `Sync folder: ${folder}`
      : "No OneDrive folder was detected on this device.";
    toggleButton.textContent = state.enabled
      ? "Disable sync"
      : "Enable sync";
    passphraseLabel.textContent = state.enabled
      ? "New sync passphrase (leave empty to keep the current one)"
      : "Sync passphrase";
    syncButton.disabled = !state.enabled;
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
        setStatus("OneDrive sync is off.");
      } catch (error) {
        setStatus(error.message || "Unable to disable sync.", "error");
      } finally {
        setBusy(false);
      }
      return;
    }
    if (!passphrase.reportValidity()) return;
    setBusy(true);
    setStatus("Uploading encrypted snapshot...");
    try {
      render(
        await window.MuscleRecoveryApi.enableSync({
          passphrase: passphrase.value,
        }),
      );
      setStatus("OneDrive sync is on.", "success");
    } catch (error) {
      setStatus(error.message || "Unable to enable sync.", "error");
    } finally {
      passphrase.value = "";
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
