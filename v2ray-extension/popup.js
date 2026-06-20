/**
 * popup.js — UI logic for the popup. Talks to background.js for proxy
 * state, and to chrome.storage for profile persistence.
 */

const els = {
  shell: document.querySelector(".shell"),
  statusDot: document.getElementById("statusDot"),
  statusText: document.getElementById("statusText"),
  toggleBtn: document.getElementById("toggleBtn"),
  toggleBtnLabel: document.getElementById("toggleBtnLabel"),
  activeCard: document.getElementById("activeCard"),
  activeProfileName: document.getElementById("activeProfileName"),
  activeProfileMeta: document.getElementById("activeProfileMeta"),
  activeProfileProto: document.getElementById("activeProfileProto"),
  profileList: document.getElementById("profileList"),
  profileCount: document.getElementById("profileCount"),
  emptyState: document.getElementById("emptyState"),
  importInput: document.getElementById("importInput"),
  importBtn: document.getElementById("importBtn"),
  importError: document.getElementById("importError"),
  optionsBtn: document.getElementById("optionsBtn"),
  drawerOverlay: document.getElementById("drawerOverlay"),
  drawerTitle: document.getElementById("drawerTitle"),
  drawerBody: document.getElementById("drawerBody"),
  drawerClose: document.getElementById("drawerClose"),
  useProfileBtn: document.getElementById("useProfileBtn"),
  copyConfigBtn: document.getElementById("copyConfigBtn"),
  deleteProfileBtn: document.getElementById("deleteProfileBtn"),
};

let state = {
  profiles: [],       // [{ id, remark, address, port, protocol, ... }]
  activeProfileId: null,
  connected: false,
  ports: { socksPort: 10808, httpPort: 10809 },
};

let drawerProfileId = null;

/* ---------- Storage helpers ---------- */

async function loadProfiles() {
  const { profiles } = await chrome.storage.local.get("profiles");
  return profiles || [];
}

async function saveProfiles(profiles) {
  await chrome.storage.local.set({ profiles });
}

function sendMessage(msg) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (resp) => resolve(resp));
  });
}

/* ---------- Render ---------- */

function render() {
  els.shell.dataset.connected = state.connected ? "true" : "false";
  els.statusText.textContent = state.connected ? "Connected" : "Disconnected";
  els.toggleBtn.dataset.state = state.connected ? "on" : "off";
  els.toggleBtnLabel.textContent = state.connected ? "Disconnect" : "Connect";

  const active = state.profiles.find((p) => p.id === state.activeProfileId);
  if (active) {
    els.activeCard.hidden = false;
    els.activeProfileName.textContent = active.remark;
    els.activeProfileMeta.textContent = `${active.address}:${active.port} · socks5 127.0.0.1:${state.ports.socksPort}`;
    els.activeProfileProto.textContent = active.protocol.toUpperCase();
  } else {
    els.activeCard.hidden = true;
  }

  els.profileCount.textContent = String(state.profiles.length);
  els.emptyState.hidden = state.profiles.length > 0;

  els.profileList.innerHTML = "";
  for (const p of state.profiles) {
    const li = document.createElement("li");
    li.className = "profile-item" + (p.id === state.activeProfileId ? " is-active" : "");
    li.dataset.id = p.id;
    li.innerHTML = `
      <span class="profile-radio"></span>
      <span class="profile-info">
        <div class="profile-name">${escapeHtml(p.remark)}</div>
        <div class="profile-addr">${escapeHtml(p.address)}:${p.port}</div>
      </span>
      <span class="profile-proto">${p.protocol}</span>
    `;
    li.addEventListener("click", () => openDrawer(p.id));
    els.profileList.appendChild(li);
  }
}

function escapeHtml(str) {
  const d = document.createElement("div");
  d.textContent = str;
  return d.innerHTML;
}

/* ---------- Connect / disconnect ---------- */

async function handleToggle() {
  els.toggleBtn.disabled = true;
  try {
    if (state.connected) {
      const resp = await sendMessage({ type: "DISCONNECT" });
      if (resp?.ok) {
        state.connected = false;
      }
    } else {
      if (!state.activeProfileId) {
        showImportError("Pick a profile first — tap one in the list below.");
        return;
      }
      const resp = await sendMessage({
        type: "CONNECT",
        profileId: state.activeProfileId,
        ports: state.ports,
      });
      if (resp?.ok) {
        state.connected = true;
      } else {
        showImportError(resp?.error || "Could not start proxy.");
      }
    }
  } finally {
    els.toggleBtn.disabled = false;
    render();
  }
}

/* ---------- Import ---------- */

function showImportError(msg) {
  els.importError.textContent = msg;
  els.importError.hidden = false;
}

function clearImportError() {
  els.importError.hidden = true;
  els.importError.textContent = "";
}

async function handleImport() {
  const raw = els.importInput.value.trim();
  clearImportError();
  if (!raw) return;

  try {
    const profile = self.RouteParser.parseShareLink(raw);
    state.profiles.push(profile);
    await saveProfiles(state.profiles);

    // If this is the first profile, make it active automatically.
    if (!state.activeProfileId) {
      state.activeProfileId = profile.id;
      await chrome.storage.local.set({ activeProfileId: profile.id });
    }

    els.importInput.value = "";
    render();
  } catch (err) {
    showImportError(err.message);
  }
}

/* ---------- Drawer (profile detail) ---------- */

function openDrawer(profileId) {
  const p = state.profiles.find((x) => x.id === profileId);
  if (!p) return;
  drawerProfileId = profileId;

  els.drawerTitle.textContent = p.remark;

  const rows = [
    ["Protocol", p.protocol.toUpperCase()],
    ["Address", p.address],
    ["Port", p.port],
    ["UUID", p.uuid],
    ["Network", p.network],
    ["Security", p.security],
  ];
  if (p.sni) rows.push(["SNI", p.sni]);
  if (p.path && p.network !== "tcp") rows.push(["Path", p.path]);
  if (p.flow) rows.push(["Flow", p.flow]);
  if (p.protocol === "vmess") rows.push(["Alter ID", p.alterId]);

  els.drawerBody.innerHTML = rows
    .map(([k, v]) => `<div class="drawer-row"><span>${k}</span><span>${escapeHtml(String(v))}</span></div>`)
    .join("");

  els.useProfileBtn.textContent =
    p.id === state.activeProfileId ? "Currently active" : "Use this profile";
  els.useProfileBtn.disabled = p.id === state.activeProfileId;

  els.drawerOverlay.hidden = false;
}

function closeDrawer() {
  els.drawerOverlay.hidden = true;
  drawerProfileId = null;
}

async function handleUseProfile() {
  if (!drawerProfileId) return;
  state.activeProfileId = drawerProfileId;
  await chrome.storage.local.set({ activeProfileId: drawerProfileId });

  // If currently connected, re-point the proxy at the new profile's config.
  if (state.connected) {
    await sendMessage({ type: "CONNECT", profileId: drawerProfileId, ports: state.ports });
  }

  closeDrawer();
  render();
}

async function handleCopyConfig() {
  const p = state.profiles.find((x) => x.id === drawerProfileId);
  if (!p) return;
  const config = self.RouteParser.buildXrayConfig(p, state.ports);
  await navigator.clipboard.writeText(JSON.stringify(config, null, 2));
  els.copyConfigBtn.textContent = "Copied!";
  setTimeout(() => (els.copyConfigBtn.textContent = "Copy Xray config"), 1400);
}

async function handleDeleteProfile() {
  if (!drawerProfileId) return;
  state.profiles = state.profiles.filter((x) => x.id !== drawerProfileId);
  await saveProfiles(state.profiles);

  if (state.activeProfileId === drawerProfileId) {
    state.activeProfileId = null;
    await chrome.storage.local.set({ activeProfileId: null });
    if (state.connected) {
      await sendMessage({ type: "DISCONNECT" });
      state.connected = false;
    }
  }

  closeDrawer();
  render();
}

/* ---------- Init ---------- */

async function init() {
  const [profiles, stored, bgState] = await Promise.all([
    loadProfiles(),
    chrome.storage.local.get(["activeProfileId", "ports"]),
    sendMessage({ type: "GET_STATE" }),
  ]);

  state.profiles = profiles;
  state.activeProfileId = stored.activeProfileId || null;
  state.ports = stored.ports || state.ports;
  if (bgState?.ok) {
    state.connected = bgState.state.connected;
  }

  render();
}

els.toggleBtn.addEventListener("click", handleToggle);
els.importBtn.addEventListener("click", handleImport);
els.importInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") handleImport();
});
els.importInput.addEventListener("input", clearImportError);
els.optionsBtn.addEventListener("click", () => chrome.runtime.openOptionsPage());
els.drawerClose.addEventListener("click", closeDrawer);
els.drawerOverlay.addEventListener("click", (e) => {
  if (e.target === els.drawerOverlay) closeDrawer();
});
els.useProfileBtn.addEventListener("click", handleUseProfile);
els.copyConfigBtn.addEventListener("click", handleCopyConfig);
els.deleteProfileBtn.addEventListener("click", handleDeleteProfile);

init();
