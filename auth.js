(() => {
  const list = document.querySelector("#profileList");
  const form = document.querySelector("#createProfileForm");
  const name = document.querySelector("#newProfileName");
  const create = document.querySelector("#createProfileButton");
  const status = document.querySelector("#authStatus");
  const cloudStatus = document.querySelector("#cloudSyncStatus");
  const cloudList = document.querySelector("#cloudSyncList");

  function setStatus(message, kind = "") {
    status.textContent = message;
    status.className = `form-status ${kind}`;
  }

  async function selectProfile(id, button) {
    button.disabled = true;
    setStatus("Opening local profile…");
    try {
      await window.MuscleRecoveryApi.selectProfile(id);
      window.location.assign("index.html");
    } catch (error) {
      button.disabled = false;
      setStatus(error.message || "Unable to open this local profile.", "error");
    }
  }

  async function load() {
    try {
      const profiles = await window.MuscleRecoveryApi.getProfiles();
      list.innerHTML = "";
      if (!profiles.length) {
        list.innerHTML = '<p class="empty-state">Create a local profile to get started.</p>';
        return;
      }
      profiles.forEach((profile) => {
        const button = document.createElement("button");
        button.className = "button button-secondary";
        button.type = "button";
        button.textContent = profile.displayName;
        button.addEventListener("click", () => selectProfile(profile.id, button));
        list.append(button);
      });
    } catch (error) {
      setStatus(error.message || "Unable to load local profiles.", "error");
    }
  }

  // Lists encrypted backups found in detected cloud folders. Runs before any
  // profile is open, so every failure is fail-soft: an empty or unreadable
  // cloud folder must never block sign-in.
  async function loadCloudSync() {
    try {
      const entries = await window.MuscleRecoveryApi.listCloudProfiles();
      cloudList.innerHTML = "";
      if (!entries.length) {
        cloudStatus.textContent =
          "No encrypted cloud backups were found on this device.";
        const empty = document.createElement("p");
        empty.className = "empty-state";
        empty.textContent =
          "Enable folder sync in Settings to share this profile.";
        cloudList.append(empty);
        return;
      }
      cloudStatus.textContent = "";
      for (const entry of entries) {
        const line = document.createElement("p");
        line.className = "field-hint";
        const name = entry.manifest?.displayName || "Unnamed profile";
        const when = entry.createdAt
          ? new Date(entry.createdAt).toLocaleString()
          : "unknown time";
        line.textContent = `${name} — ${entry.provider} — ${when}`;
        cloudList.append(line);
      }
    } catch (error) {
      cloudStatus.textContent = "";
      const empty = document.createElement("p");
      empty.className = "empty-state";
      empty.textContent = "Cloud backups could not be listed.";
      cloudList.append(empty);
    }
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    create.disabled = true;
    setStatus("Creating local profile…");
    try {
      await window.MuscleRecoveryApi.createProfile(name.value);
      window.location.assign("index.html");
    } catch (error) {
      create.disabled = false;
      setStatus(error.message || "Unable to create this local profile.", "error");
    }
  });

  load();
  loadCloudSync();
})();
