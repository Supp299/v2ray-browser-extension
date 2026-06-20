/**
 * background.js — Manifest V3 service worker.
 *
 * Owns the actual chrome.proxy state. The popup sends messages here
 * rather than touching chrome.proxy directly, so proxy state stays
 * consistent even if the popup is closed.
 */

const DEFAULT_PORTS = { socksPort: 10808, httpPort: 10809 };

async function getState() {
  const { connected, activeProfileId, ports } = await chrome.storage.local.get([
    "connected",
    "activeProfileId",
    "ports",
  ]);
  return {
    connected: !!connected,
    activeProfileId: activeProfileId || null,
    ports: ports || DEFAULT_PORTS,
  };
}

async function setProxy(ports) {
  const config = {
    mode: "fixed_servers",
    rules: {
      singleProxy: {
        scheme: "socks5",
        host: "127.0.0.1",
        port: ports.socksPort,
      },
      bypassList: ["localhost", "127.0.0.1"],
    },
  };
  await chrome.proxy.settings.set({ value: config, scope: "regular" });
}

async function clearProxy() {
  await chrome.proxy.settings.clear({ scope: "regular" });
}

async function connect(profileId, ports) {
  const usePorts = ports || DEFAULT_PORTS;
  await setProxy(usePorts);
  await chrome.storage.local.set({
    connected: true,
    activeProfileId: profileId,
    ports: usePorts,
  });
  updateIcon(true);
  notify("Connected", "Browser traffic is now routed through your proxy.");
}

async function disconnect() {
  await clearProxy();
  await chrome.storage.local.set({ connected: false });
  updateIcon(false);
  notify("Disconnected", "Browser traffic is back to direct connection.");
}

function updateIcon(connected) {
  const path = connected
    ? {
        16: "icons/icon16.png",
        32: "icons/icon32.png",
        48: "icons/icon48.png",
        128: "icons/icon128.png",
      }
    : {
        16: "icons/icon16.png",
        32: "icons/icon32.png",
        48: "icons/icon48.png",
        128: "icons/icon128.png",
      };
  chrome.action.setIcon({ path });
  chrome.action.setBadgeText({ text: connected ? "ON" : "" });
  chrome.action.setBadgeBackgroundColor({ color: "#5EEAD4" });
}

// React to errors from the proxy (e.g. PAC errors) by surfacing them.
chrome.proxy.onProxyError.addListener((details) => {
  notify("Proxy error", details.error || "The proxy reported an error.");
});

function notify(title, message) {
  chrome.notifications.create({
    type: "basic",
    iconUrl: "icons/icon128.png",
    title: `Routeway — ${title}`,
    message,
  });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      switch (msg.type) {
        case "GET_STATE": {
          sendResponse({ ok: true, state: await getState() });
          break;
        }
        case "CONNECT": {
          await connect(msg.profileId, msg.ports);
          sendResponse({ ok: true, state: await getState() });
          break;
        }
        case "DISCONNECT": {
          await disconnect();
          sendResponse({ ok: true, state: await getState() });
          break;
        }
        default:
          sendResponse({ ok: false, error: "Unknown message type" });
      }
    } catch (err) {
      sendResponse({ ok: false, error: err.message });
    }
  })();
  return true; // keep the message channel open for async sendResponse
});

// On install, make sure icon reflects current (disconnected) state.
chrome.runtime.onInstalled.addListener(async () => {
  const state = await getState();
  updateIcon(state.connected);
});
