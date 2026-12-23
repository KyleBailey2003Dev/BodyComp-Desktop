// Shared theme controls used by settings.html and theme-settings.html.
// Requires theme.js (window.BodyCompTheme) and api.js
// (window.MuscleRecoveryApi) to load first, and the theme markup
// (#themePreset, #themeCustom, color inputs, #themeResetColors,
// #themeStatus) to be present on the page.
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