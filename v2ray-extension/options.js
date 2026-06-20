const socksInput = document.getElementById("socksPort");
const httpInput = document.getElementById("httpPort");
const saveBtn = document.getElementById("saveBtn");
const savedTag = document.getElementById("savedTag");

const DEFAULTS = { socksPort: 10808, httpPort: 10809 };

async function init() {
  const { ports } = await chrome.storage.local.get("ports");
  const p = ports || DEFAULTS;
  socksInput.value = p.socksPort;
  httpInput.value = p.httpPort;
}

async function save() {
  const ports = {
    socksPort: Number(socksInput.value) || DEFAULTS.socksPort,
    httpPort: Number(httpInput.value) || DEFAULTS.httpPort,
  };
  await chrome.storage.local.set({ ports });
  savedTag.hidden = false;
  setTimeout(() => (savedTag.hidden = true), 1800);
}

saveBtn.addEventListener("click", save);
init();
