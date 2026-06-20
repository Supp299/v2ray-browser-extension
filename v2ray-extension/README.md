# Routeway — VLESS/VMess Proxy Switch

A Chrome extension that imports `vless://` / `vmess://` share links, generates
the matching Xray-core config, and switches your browser's proxy to your local
Xray-core instance with one click.

## Important: what this is (and isn't)

Chrome extensions run in a sandbox with **no raw TCP/UDP socket access** —
only `fetch`/`XHR` and the proxy-selection API. VLESS and VMess require opening
real sockets and doing protocol-level framing/encryption, which only a native
process can do. **No browser extension, from anyone, can speak VLESS/VMess by
itself.**

So Routeway does the two things an extension *can* do well:
1. Parse your share link and generate a ready-to-run **Xray-core** `config.json`
2. Flip the browser's proxy setting to point at Xray-core's local SOCKS5 port

You still need **Xray-core** itself running locally to do the actual proxying.

## Install the extension

1. Open `chrome://extensions`
2. Enable **Developer mode** (top right)
3. Click **Load unpacked**
4. Select this folder (`v2ray-extension/`)
5. Pin the "Routeway" icon to your toolbar

## One-time setup

1. **Install Xray-core** on the same machine as your browser:
   https://github.com/XTLS/Xray-core/releases (or use a GUI wrapper like v2rayN/v2rayA)
2. Open the Routeway popup, paste your `vless://` or `vmess://` link into the
   field at the bottom, and click **+** to import it.
3. Click the imported profile to open its detail view, then click
   **Copy Xray config**. Paste it into a file named `config.json`.
4. Run Xray-core with that config:
   ```
   xray run -c config.json
   ```
   Leave this running in a terminal (or set it up as a background service).
5. Back in the popup, the profile should be selected as **Active profile**.
   Click **Connect**. Routeway points Chrome's proxy at `127.0.0.1:10808`
   (SOCKS5) — Xray-core handles the real connection to your server from there.
6. Click **Disconnect** any time to return to a direct connection.

If your Xray-core config uses different local ports, open the extension's
**Settings** (gear icon) and update the SOCKS5/HTTP ports to match.

## Files

```
manifest.json     Manifest V3 config (permissions: proxy, storage, notifications)
background.js     Service worker — owns chrome.proxy state
popup.html/css/js Main UI — import links, manage profiles, connect/disconnect
options.html/css/js  Settings page — local port config + setup instructions
lib/parser.js     vless:// / vmess:// link parsing + Xray-core config generation
icons/            Toolbar icons
```

## Notes on the proxy scope

Routeway sets the proxy at `scope: "regular"`, i.e. for your whole normal
browsing profile (not just one tab — Chrome's proxy API doesn't support
per-tab proxies). `localhost`/`127.0.0.1` are bypassed so local development
still works normally while connected.
