(() => {
  const STORAGE_KEY = "bodycomp-theme";

  const presets = {
    slate: {
      label: "Slate (default)",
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
        "--text": "#1d2534",
        "--muted": "#5a6472",
        "--quiet": "#8a93a2",
        "--line": "rgba(15, 23, 42, 0.12)",
        "--line-strong": "rgba(15, 23, 42, 0.22)",
        "--accent": "#1f7fd1",
        "--accent-soft": "rgba(31, 127, 209, 0.14)",
        "--muscle": "#1f7fd1",
        "--muscle-dim": "#5aa4e0",
        "--body": "#d4dbe6",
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
        "--text": "#e8ecf3",
        "--muted": "#8b95a5",
        "--quiet": "#5f6979",
        "--line": "rgba(255, 255, 255, 0.08)",
        "--line-strong": "rgba(255, 255, 255, 0.16)",
        "--accent": "#55b7ff",
        "--accent-soft": "rgba(85, 183, 255, 0.16)",
        "--muscle": "#2f7fca",
        "--muscle-dim": "#235c98",
        "--body": "#171c25",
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
        "--text": "#eceef1",
        "--muted": "#9ba1a9",
        "--quiet": "#6d737c",
        "--line": "rgba(255, 255, 255, 0.1)",
        "--line-strong": "rgba(255, 255, 255, 0.2)",
        "--accent": "#c9ced6",
        "--accent-soft": "rgba(201, 206, 214, 0.16)",
        "--muscle": "#8d949e",
        "--muscle-dim": "#5f656e",
        "--body": "#22252a",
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