(() => {
  const STORAGE_KEY = "bodycomp-theme";

  const presets = {
    slate: {
      label: "Glass (default)",
      vars: {},
    },
    light: {
      label: "Light",
      vars: {
        "color-scheme": "light",
        "--bg": "#eef1f6",
        "--surface": "#ffffff",
        "--surface-2": "#e4e9f1",
        "--surface-3": "#f3f5f9",
        "--glass": "rgba(255, 255, 255, 0.6)",
        "--glass-strong": "rgba(255, 255, 255, 0.8)",
        "--glass-line": "rgba(15, 23, 42, 0.12)",
        "--glass-deep": "rgba(228, 233, 241, 0.7)",
        "--text": "#1d2534",
        "--muted": "#5a6472",
        "--quiet": "#8a93a2",
        "--line": "rgba(15, 23, 42, 0.12)",
        "--line-strong": "rgba(15, 23, 42, 0.22)",
        "--accent": "#1f7fd1",
        "--accent-2": "#6a5ae0",
        "--accent-soft": "rgba(31, 127, 209, 0.14)",
        "--accent-grad": "linear-gradient(135deg, #1f7fd1, #6a5ae0)",
        "--glow": "0 0 26px rgba(31, 127, 209, 0.22)",
        "--muscle": "#1f7fd1",
        "--muscle-dim": "#5aa4e0",
        "--body": "#d4dbe6",
        "--radius": "18px",
        "--radius-sm": "12px",
        "--shadow": "0 18px 44px rgba(15, 23, 42, 0.14)",
      },
    },
    dark: {
      label: "Dark",
      vars: {
        "--bg": "#101318",
        "--surface": "#1a1f28",
        "--surface-2": "#0c0f14",
        "--surface-3": "#151a22",
        "--glass": "rgba(255, 255, 255, 0.05)",
        "--glass-strong": "rgba(255, 255, 255, 0.08)",
        "--glass-line": "rgba(255, 255, 255, 0.12)",
        "--glass-deep": "rgba(5, 7, 10, 0.5)",
        "--text": "#e8ecf3",
        "--muted": "#8b95a5",
        "--quiet": "#5f6979",
        "--line": "rgba(255, 255, 255, 0.08)",
        "--line-strong": "rgba(255, 255, 255, 0.16)",
        "--accent": "#55b7ff",
        "--accent-2": "#7c6bff",
        "--accent-soft": "rgba(85, 183, 255, 0.16)",
        "--accent-grad": "linear-gradient(135deg, #55b7ff, #7c6bff)",
        "--glow": "0 0 26px rgba(85, 183, 255, 0.28)",
        "--muscle": "#2f7fca",
        "--muscle-dim": "#235c98",
        "--body": "#171c25",
        "--radius": "18px",
        "--radius-sm": "12px",
        "--shadow": "0 22px 60px rgba(0, 0, 0, 0.5)",
      },
    },
    mono: {
      label: "Monochrome",
      vars: {
        "--bg": "#1b1d21",
        "--surface": "#26292e",
        "--surface-2": "#141619",
        "--surface-3": "#1f2226",
        "--glass": "rgba(255, 255, 255, 0.05)",
        "--glass-strong": "rgba(255, 255, 255, 0.09)",
        "--glass-line": "rgba(255, 255, 255, 0.14)",
        "--glass-deep": "rgba(10, 11, 13, 0.45)",
        "--text": "#eceef1",
        "--muted": "#9ba1a9",
        "--quiet": "#6d737c",
        "--line": "rgba(255, 255, 255, 0.1)",
        "--line-strong": "rgba(255, 255, 255, 0.2)",
        "--accent": "#c9ced6",
        "--accent-2": "#9aa1ab",
        "--accent-soft": "rgba(201, 206, 214, 0.16)",
        "--accent-grad": "linear-gradient(135deg, #c9ced6, #9aa1ab)",
        "--glow": "0 0 26px rgba(201, 206, 214, 0.18)",
        "--muscle": "#8d949e",
        "--muscle-dim": "#5f656e",
        "--body": "#22252a",
        "--radius": "18px",
        "--radius-sm": "12px",
        "--shadow": "0 22px 60px rgba(0, 0, 0, 0.35)",
      },
    },
  };

  const root = document.documentElement;

  function normalize(theme) {
    return {
      preset:
        theme && typeof theme.preset === "string" && presets[theme.preset]
          ? theme.preset
          : "slate",
      custom:
        theme && theme.custom && typeof theme.custom === "object"
          ? theme.custom
          : null,
    };
  }

  function readCache() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      return raw ? normalize(JSON.parse(raw)) : normalize(null);
    } catch {
      return normalize(null);
    }
  }

  function writeCache(theme) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(theme));
    } catch {
      // Storage can be unavailable; the theme still applies for this page.
    }
  }

  function apply(theme) {
    const next = normalize(theme);
    root.removeAttribute("style");
    if (next.preset !== "slate") {
      for (const [name, value] of Object.entries(presets[next.preset].vars)) {
        root.style.setProperty(name, value);
      }
    }
    if (next.custom) {
      for (const [name, value] of Object.entries(next.custom)) {
        if (/^--[\w-]+$/.test(name) && typeof value === "string") {
          root.style.setProperty(name, value);
        }
      }
    }
    return next;
  }

  function current() {
    return readCache();
  }

  // Applies the theme and caches it locally so the next page load has no flash.
  function save(theme) {
    const next = apply(theme);
    writeCache(next);
    return next;
  }

  // Apply the cached theme immediately, then prefer the profile-saved theme
  // once the data service is available (theme.js loads before api.js).
  apply(readCache());

  document.addEventListener("DOMContentLoaded", () => {
    if (!window.MuscleRecoveryApi?.getSettings) return;
    window.MuscleRecoveryApi.getSettings()
      .then((settings) => {
        if (settings?.theme) {
          writeCache(apply(settings.theme));
        }
      })
      .catch(() => {
        // No active profile (e.g. the auth screen); the cached theme stands.
      });
  });

  window.BodyCompTheme = { presets, current, save, apply };
})();