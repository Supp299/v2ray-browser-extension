/**
 * lib/parser.js
 *
 * Parses vless:// and vmess:// share links into a normalized profile object,
 * and generates the matching Xray-core JSON config for that profile.
 *
 * This extension does NOT implement the VLESS/VMess protocol itself —
 * browser extensions cannot open raw TCP/TLS sockets. Instead it prepares
 * config for a local Xray-core process and points the browser's proxy
 * (chrome.proxy) at the local SOCKS5 port Xray-core exposes.
 */

/* ---------- Utilities ---------- */

function safeAtob(str) {
  // base64url -> base64, then decode
  const padded = str.replace(/-/g, "+").replace(/_/g, "/");
  const pad = padded.length % 4 === 0 ? "" : "=".repeat(4 - (padded.length % 4));
  return atob(padded + pad);
}

function genId(prefix = "profile") {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/* ---------- VLESS parsing ----------
 * vless://uuid@host:port?encryption=none&security=tls&type=ws&host=...&path=...&sni=...&fp=...&alpn=...#remark
 */
function parseVless(link) {
  const url = new URL(link);
  if (url.protocol !== "vless:") throw new Error("Not a vless:// link");

  const uuid = decodeURIComponent(url.username);
  const address = url.hostname;
  const port = Number(url.port);
  const params = url.searchParams;
  const remark = decodeURIComponent(url.hash.replace(/^#/, "")) || address;

  if (!uuid) throw new Error("Missing UUID in vless link");
  if (!address || !port) throw new Error("Missing host or port in vless link");

  return {
    id: genId("vless"),
    protocol: "vless",
    remark,
    address,
    port,
    uuid,
    encryption: params.get("encryption") || "none",
    flow: params.get("flow") || "",
    network: params.get("type") || "tcp", // tcp, ws, grpc, http, etc.
    security: params.get("security") || "none", // none, tls, reality
    sni: params.get("sni") || params.get("host") || address,
    fingerprint: params.get("fp") || "chrome",
    alpn: params.get("alpn") || "",
    path: params.get("path") ? decodeURIComponent(params.get("path")) : "/",
    host: params.get("host") || "",
    serviceName: params.get("serviceName") || "",
    publicKey: params.get("pbk") || "",
    shortId: params.get("sid") || "",
    spiderX: params.get("spx") || "",
    raw: link,
  };
}

/* ---------- VMess parsing ----------
 * vmess://BASE64(JSON { v, ps, add, port, id, aid, net, type, host, path, tls, sni, ... })
 */
function parseVmess(link) {
  if (!link.startsWith("vmess://")) throw new Error("Not a vmess:// link");
  const b64 = link.slice("vmess://".length);
  let json;
  try {
    json = JSON.parse(safeAtob(b64));
  } catch (e) {
    throw new Error("Could not decode vmess link (invalid base64/JSON)");
  }

  if (!json.add || !json.port || !json.id) {
    throw new Error("vmess link missing required fields (add/port/id)");
  }

  return {
    id: genId("vmess"),
    protocol: "vmess",
    remark: json.ps || json.add,
    address: json.add,
    port: Number(json.port),
    uuid: json.id,
    alterId: Number(json.aid || 0),
    cipher: json.scy || "auto",
    network: json.net || "tcp",
    security: json.tls === "tls" ? "tls" : "none",
    sni: json.sni || json.host || json.add,
    fingerprint: json.fp || "chrome",
    alpn: json.alpn || "",
    path: json.path || "/",
    host: json.host || "",
    type: json.type || "none", // header type for tcp (e.g. http obfuscation)
    raw: link,
  };
}

/* ---------- Entry point ---------- */

function parseShareLink(link) {
  const trimmed = link.trim();
  if (trimmed.startsWith("vless://")) return parseVless(trimmed);
  if (trimmed.startsWith("vmess://")) return parseVmess(trimmed);
  throw new Error("Unrecognized link — expected vless:// or vmess://");
}

/* ---------- Xray-core config generation ----------
 * Produces a complete config.json for Xray-core, exposing a local SOCKS5
 * (and HTTP) inbound that the extension will point the browser at.
 */
function buildStreamSettings(profile) {
  const stream = {
    network: profile.network || "tcp",
  };

  if (profile.security === "tls") {
    stream.security = "tls";
    stream.tlsSettings = {
      serverName: profile.sni || profile.address,
      fingerprint: profile.fingerprint || "chrome",
      alpn: profile.alpn ? profile.alpn.split(",") : undefined,
      allowInsecure: false,
    };
  } else if (profile.security === "reality") {
    stream.security = "reality";
    stream.realitySettings = {
      serverName: profile.sni || profile.address,
      fingerprint: profile.fingerprint || "chrome",
      publicKey: profile.publicKey || "",
      shortId: profile.shortId || "",
      spiderX: profile.spiderX || "",
    };
  } else {
    stream.security = "none";
  }

  switch (profile.network) {
    case "ws":
      stream.wsSettings = {
        path: profile.path || "/",
        headers: profile.host ? { Host: profile.host } : {},
      };
      break;
    case "grpc":
      stream.grpcSettings = {
        serviceName: profile.serviceName || "",
      };
      break;
    case "http":
    case "h2":
      stream.httpSettings = {
        path: profile.path || "/",
        host: profile.host ? [profile.host] : [],
      };
      break;
    case "tcp":
      if (profile.type === "http") {
        stream.tcpSettings = {
          header: {
            type: "http",
            request: {
              path: [profile.path || "/"],
              headers: profile.host ? { Host: [profile.host] } : {},
            },
          },
        };
      }
      break;
    default:
      break;
  }

  return stream;
}

function buildOutbound(profile) {
  if (profile.protocol === "vless") {
    return {
      protocol: "vless",
      settings: {
        vnext: [
          {
            address: profile.address,
            port: profile.port,
            users: [
              {
                id: profile.uuid,
                encryption: profile.encryption || "none",
                flow: profile.flow || undefined,
              },
            ],
          },
        ],
      },
      streamSettings: buildStreamSettings(profile),
      tag: "proxy",
    };
  }

  if (profile.protocol === "vmess") {
    return {
      protocol: "vmess",
      settings: {
        vnext: [
          {
            address: profile.address,
            port: profile.port,
            users: [
              {
                id: profile.uuid,
                alterId: profile.alterId || 0,
                security: profile.cipher || "auto",
              },
            ],
          },
        ],
      },
      streamSettings: buildStreamSettings(profile),
      tag: "proxy",
    };
  }

  throw new Error(`Unsupported protocol: ${profile.protocol}`);
}

/**
 * Builds a full Xray-core config.json for the given profile.
 * socksPort/httpPort are the LOCAL ports Xray-core will listen on;
 * the extension points chrome.proxy at these.
 */
function buildXrayConfig(profile, { socksPort = 10808, httpPort = 10809 } = {}) {
  return {
    log: { loglevel: "warning" },
    inbounds: [
      {
        listen: "127.0.0.1",
        port: socksPort,
        protocol: "socks",
        settings: { udp: true, auth: "noauth" },
        tag: "socks-in",
      },
      {
        listen: "127.0.0.1",
        port: httpPort,
        protocol: "http",
        settings: {},
        tag: "http-in",
      },
    ],
    outbounds: [
      buildOutbound(profile),
      { protocol: "freedom", tag: "direct" },
      { protocol: "blackhole", tag: "block" },
    ],
    routing: {
      domainStrategy: "AsIs",
      rules: [
        { type: "field", outboundTag: "proxy", port: "0-65535" },
      ],
    },
  };
}

/* Export for use in popup.js / background.js (loaded as classic scripts) */
self.RouteParser = {
  parseShareLink,
  buildXrayConfig,
};
