/* LinkeTun 2.1 Xray helpers: share links / Clash YAML -> Xray outbounds */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.LTXray = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const MARK = 0x800000;
  const JUNK = /剩余流量|套餐|到期|过期|已用流量|重置|官网|订阅|客服|试用|无法使用|升级客户端|直连地址|TG群|邀请好友/i;
  const UNSUPPORTED = new Set(["hysteria2", "hy2", "tuic", "anytls", "wireguard"]);

  function b64d(s) {
    s = String(s || "").replace(/-/g, "+").replace(/_/g, "/").replace(/\s+/g, "");
    while (s.length % 4) s += "=";
    const bin = atob(s);
    let out = "";
    for (let i = 0; i < bin.length; i++) out += String.fromCharCode(bin.charCodeAt(i));
    try { return decodeURIComponent(escape(out)); } catch (_) { return out; }
  }

  function scalar(v) {
    v = String(v == null ? "" : v).trim();
    if ((v.startsWith("'") && v.endsWith("'")) || (v.startsWith('"') && v.endsWith('"'))) v = v.slice(1, -1);
    if (v === "true") return true;
    if (v === "false") return false;
    if (v === "null" || v === "~") return null;
    if (/^\d+$/.test(v)) return Number(v);
    return v;
  }

  function splitFlow(s) {
    const out = [];
    let cur = "", depth = 0, quote = "";
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (quote) {
        cur += c;
        if (c === quote) quote = "";
        continue;
      }
      if (c === "'" || c === '"') { quote = c; cur += c; continue; }
      if (c === "{" || c === "[") depth++;
      if (c === "}" || c === "]") depth--;
      if (c === "," && depth === 0) { out.push(cur); cur = ""; continue; }
      cur += c;
    }
    if (cur.trim()) out.push(cur);
    return out;
  }

  function parseFlowMap(body) {
    body = String(body || "").trim();
    if (body.startsWith("{")) body = body.slice(1);
    if (body.endsWith("}")) body = body.slice(0, -1);
    const out = {};
    for (const part of splitFlow(body)) {
      const i = part.indexOf(":");
      if (i < 0) continue;
      const key = part.slice(0, i).trim();
      let val = part.slice(i + 1).trim();
      if (!key) continue;
      if (val.startsWith("{")) out[key] = parseFlowMap(val);
      else if (val.startsWith("[") && val.endsWith("]")) {
        out[key] = splitFlow(val.slice(1, -1)).map(scalar);
      } else out[key] = scalar(val);
    }
    return out;
  }

  function parseBlock(lines) {
    const out = {};
    const stack = [{ indent: -1, obj: out }];
    for (let raw of lines) {
      if (!raw.trim() || raw.trim().startsWith("#")) continue;
      const indent = raw.match(/^ */)[0].length;
      let s = raw.trim();
      if (s.startsWith("- ")) s = s.slice(2).trim();
      const m = s.match(/^([^:]+):\s*(.*)$/);
      if (!m) continue;
      const key = m[1].trim();
      const val = m[2].trim();
      while (stack.length > 1 && stack[stack.length - 1].indent >= indent) stack.pop();
      const parent = stack[stack.length - 1].obj;
      if (!val) {
        const child = {};
        parent[key] = child;
        stack.push({ indent, obj: child });
      } else if (val.startsWith("{")) parent[key] = parseFlowMap(val);
      else parent[key] = scalar(val);
    }
    return out;
  }

  function proxyBlocks(text) {
    const lines = String(text || "").replace(/\r/g, "").split("\n");
    let inProxies = false, blocks = [], cur = null;
    for (const line of lines) {
      if (/^proxies:\s*$/.test(line)) { inProxies = true; continue; }
      if (inProxies && /^[A-Za-z0-9_-]+:\s*/.test(line)) break;
      if (!inProxies) continue;
      if (/^\s*-\s+/.test(line)) {
        if (cur) blocks.push(cur);
        cur = line;
      } else if (cur) cur += "\n" + line;
    }
    if (cur) blocks.push(cur);
    return blocks;
  }

  function parseProxy(block) {
    block = String(block).trim();
    if (block.startsWith("- {")) {
      const body = block.replace(/^-\s*/, "");
      return parseFlowMap(body);
    }
    const lines = block.split("\n");
    lines[0] = lines[0].replace(/^\s*-\s*/, "  ");
    return parseBlock(lines);
  }

  function hostPort(server, port) {
    return { address: String(server || ""), port: Number(port) || 443 };
  }

  function baseStream(p) {
    const network = String(p.network || "tcp").toLowerCase();
    const tls = !!(p.tls || p.security === "tls" || p.security === "reality" || p["reality-opts"]);
    const reality = !!p["reality-opts"] || p.security === "reality";
    const stream = { network, security: reality ? "reality" : (tls ? "tls" : "none") };
    const fp = p["client-fingerprint"] || p.fingerprint || "chrome";
    const sni = p.servername || p.sni || p["server-name"] || "";
    if (tls && !reality) {
      stream.tlsSettings = { serverName: sni, allowInsecure: !!p["skip-cert-verify"], fingerprint: fp };
      if (p.alpn) stream.tlsSettings.alpn = Array.isArray(p.alpn) ? p.alpn : String(p.alpn).split(",");
    }
    if (reality) {
      const ro = p["reality-opts"] || {};
      stream.realitySettings = {
        serverName: sni || p.servername || "",
        fingerprint: fp,
        publicKey: ro["public-key"] || p.pbk || "",
        shortId: ro["short-id"] || p.sid || "",
        spiderX: ro["spider-x"] || p.spx || "/"
      };
    }
    if (network === "ws") {
      const w = p["ws-opts"] || {};
      stream.wsSettings = { path: w.path || p.path || "/" };
      const host = (w.headers && w.headers.Host) || w.headers?.host || p.host;
      if (host) stream.wsSettings.headers = { Host: host };
    } else if (network === "grpc") {
      const g = p["grpc-opts"] || {};
      stream.grpcSettings = { serviceName: g["grpc-service-name"] || p.serviceName || "" };
    } else if (network === "xhttp") {
      const x = p["xhttp-opts"] || {};
      stream.xhttpSettings = { path: x.path || p.path || "/", host: x.host || p.host || "", mode: x.mode || "auto" };
    } else if (network === "http" || p["http-opts"]) {
      stream.network = "tcp";
      const h = p["http-opts"] || {};
      stream.tcpSettings = { header: { type: "http", request: { path: h.path || ["/"], headers: h.headers || {} } } };
    }
    stream.sockopt = { mark: MARK, interface: "__IFACE__" };
    return stream;
  }

  function clashToOutbound(p) {
    const type = String(p.type || "").toLowerCase();
    if (UNSUPPORTED.has(type)) return null;
    const hp = hostPort(p.server, p.port);
    const stream = baseStream(p);
    let out = { tag: "proxy", streamSettings: stream };
    if (type === "vless") {
      out.protocol = "vless";
      out.settings = { vnext: [Object.assign({}, hp, { users: [{ id: p.uuid, encryption: p.encryption || "none", flow: p.flow || "" }] })] };
    } else if (type === "vmess") {
      out.protocol = "vmess";
      out.settings = { vnext: [Object.assign({}, hp, { users: [{ id: p.uuid, alterId: Number(p.alterId || p.alterid || 0), security: p.cipher || "auto" }] })] };
    } else if (type === "trojan") {
      out.protocol = "trojan";
      out.settings = { servers: [Object.assign({}, hp, { password: p.password })] };
    } else if (type === "ss" || type === "shadowsocks") {
      out.protocol = "shadowsocks";
      out.settings = { servers: [Object.assign({}, hp, { method: p.cipher, password: p.password })] };
    } else return null;
    return out;
  }

  function parseShare(link) {
    link = String(link || "").trim();
    if (!link) return null;
    try {
      if (/^vless:\/\//i.test(link)) return parseVless(link);
      if (/^vmess:\/\//i.test(link)) return parseVmess(link);
      if (/^trojan:\/\//i.test(link)) return parseTrojan(link);
      if (/^ss:\/\//i.test(link)) return parseSS(link);
    } catch (_) {}
    return null;
  }

  function parseVless(link) {
    const u = new URL(link);
    const q = Object.fromEntries(u.searchParams.entries());
    const name = decodeURIComponent(u.hash.slice(1) || q.remarks || "VLESS");
    const p = { type: "vless", name, server: u.hostname, port: Number(u.port) || 443, uuid: decodeURIComponent(u.username), network: q.type || "tcp",
      security: q.security || (q.pbk ? "reality" : ""), tls: q.security === "tls" || q.security === "reality", sni: q.sni || "", host: q.host || "",
      path: q.path ? decodeURIComponent(q.path) : "", flow: q.flow || "", "client-fingerprint": q.fp || "chrome", "skip-cert-verify": q.allowInsecure === "1",
      "reality-opts": q.pbk ? { "public-key": q.pbk, "short-id": q.sid || "", "spider-x": q.spx || "/" } : undefined };
    if (q.type === "grpc") p["grpc-opts"] = { "grpc-service-name": q.serviceName || q.path || "" };
    if (q.type === "ws") p["ws-opts"] = { path: p.path, headers: q.host ? { Host: q.host } : {} };
    if (q.type === "xhttp") p["xhttp-opts"] = { path: p.path, host: q.host || "", mode: q.mode || "auto" };
    return { name, type: "vless", server: p.server, port: p.port, outbound: clashToOutbound(p) };
  }

  function parseVmess(link) {
    const j = JSON.parse(b64d(link.slice(8)));
    const p = { type: "vmess", name: j.ps || "VMess", server: j.add, port: Number(j.port) || 443, uuid: j.id, alterId: j.aid || 0, cipher: j.scy || "auto",
      network: j.net || "tcp", tls: j.tls === "tls", sni: j.sni || "", host: j.host || "", path: j.path || "", "skip-cert-verify": !!j.allowInsecure };
    if (p.network === "ws") p["ws-opts"] = { path: p.path, headers: p.host ? { Host: p.host } : {} };
    if (p.network === "grpc") p["grpc-opts"] = { "grpc-service-name": p.path };
    if (j.fp) p["client-fingerprint"] = j.fp;
    return { name: p.name, type: "vmess", server: p.server, port: p.port, outbound: clashToOutbound(p) };
  }

  function parseTrojan(link) {
    const u = new URL(link);
    const q = Object.fromEntries(u.searchParams.entries());
    const p = { type: "trojan", name: decodeURIComponent(u.hash.slice(1) || "Trojan"), server: u.hostname, port: Number(u.port) || 443,
      password: decodeURIComponent(u.username), tls: true, sni: q.sni || q.peer || "", "skip-cert-verify": q.allowInsecure === "1",
      network: q.type || "tcp", path: q.path ? decodeURIComponent(q.path) : "", host: q.host || "", "client-fingerprint": q.fp || "chrome" };
    if (p.network === "ws") p["ws-opts"] = { path: p.path, headers: p.host ? { Host: p.host } : {} };
    if (p.network === "grpc") p["grpc-opts"] = { "grpc-service-name": q.serviceName || p.path };
    return { name: p.name, type: "trojan", server: p.server, port: p.port, outbound: clashToOutbound(p) };
  }

  function parseSS(link) {
    let body = link.slice(5).split("#")[0];
    const name = decodeURIComponent((link.split("#")[1] || "SS"));
    let method, password, host, port;
    if (body.includes("@")) {
      const at = body.lastIndexOf("@");
      const cred = b64d(body.slice(0, at));
      const i = cred.indexOf(":");
      method = cred.slice(0, i); password = cred.slice(i + 1);
      const hp = body.slice(at + 1).split("?")[0];
      host = hp.slice(0, hp.lastIndexOf(":")); port = Number(hp.slice(hp.lastIndexOf(":") + 1));
    } else {
      const dec = b64d(body); const at = dec.lastIndexOf("@"); const cred = dec.slice(0, at); const hp = dec.slice(at + 1);
      const i = cred.indexOf(":"); method = cred.slice(0, i); password = cred.slice(i + 1);
      host = hp.slice(0, hp.lastIndexOf(":")); port = Number(hp.slice(hp.lastIndexOf(":") + 1));
    }
    const p = { type: "ss", name, server: host, port, cipher: method, password };
    return { name, type: "ss", server: host, port, outbound: clashToOutbound(p) };
  }

  function parseSubscription(text) {
    text = String(text || "").replace(/\r/g, "");
    if (/^\s*proxies\s*:/m.test(text)) {
      const out = [];
      for (const b of proxyBlocks(text)) {
        const p = parseProxy(b);
        if (!p || !p.name || !p.server || !p.type) continue;
        if (JUNK.test(String(p.name))) continue;
        const ob = clashToOutbound(p);
        if (ob) out.push({ name: String(p.name), type: String(p.type), server: String(p.server), port: Number(p.port) || 443, outbound: ob });
      }
      return out;
    }
    let body = text.trim();
    if (!/^(vless|vmess|trojan|ss|hysteria2|hy2|tuic):\/\//im.test(body)) {
      try { body = b64d(body); } catch (_) {}
    }
    const out = [];
    for (const line of body.split("\n")) {
      const n = parseShare(line.trim());
      if (n && n.outbound && !JUNK.test(n.name)) out.push(n);
    }
    return out;
  }

  function buildConfig(nodes, selectedId, opts) {
    opts = opts || {};
    const node = (nodes || []).find((n) => n.id === selectedId) || (nodes || [])[0];
    if (!node) throw new Error("no node");
    const proxy = JSON.parse(JSON.stringify(node.outbound));
    proxy.tag = "proxy";
    proxy.streamSettings = proxy.streamSettings || {};
    proxy.streamSettings.sockopt = proxy.streamSettings.sockopt || {};
    proxy.streamSettings.sockopt.mark = MARK;
    proxy.streamSettings.sockopt.interface = "__IFACE__";
    const direct = { tag: "direct", protocol: "freedom", settings: { domainStrategy: "UseIP" }, streamSettings: { sockopt: { mark: MARK, interface: "__IFACE__" } } };
    const block = { tag: "block", protocol: "blackhole" };
    const outbounds = [proxy, direct, block];
    const mode = opts.mode || "rule";
    const rules = [];
    const inbounds = [{
      tag: "socks-in", listen: "127.0.0.1", port: 1080, protocol: "socks",
      settings: { auth: "noauth", udp: true, ip: "127.0.0.1" },
      sniffing: { enabled: true, destOverride: ["http", "tls", "quic"] }
    }];
    let dnsCfg = null;
    if (opts.dnsTun) {
      outbounds.push({ tag: "dns-out", protocol: "dns" });
      inbounds.push({ tag: "dns-in", listen: "127.0.0.1", port: 5353, protocol: "dokodemo-door", settings: { network: "tcp,udp", address: "127.0.0.1", port: 53 } });
      rules.push({ type: "field", inboundTag: ["dns-in"], outboundTag: "dns-out" });
      rules.push({ type: "field", inboundTag: ["socks-in"], network: "tcp,udp", port: 53, outboundTag: "dns-out" });
      rules.push({ type: "field", inboundTag: ["dns_out"], ip: ["1.1.1.1", "8.8.8.8"], outboundTag: "proxy" });
      rules.push({ type: "field", inboundTag: ["dns_out"], ip: ["223.5.5.5"], outboundTag: "direct" });
      dnsCfg = {
        tag: "dns_out",
        queryStrategy: "UseIPv4",
        servers: [
          { address: "https://1.1.1.1/dns-query", domains: ["geosite:geolocation-!cn"] },
          { address: "223.5.5.5", domains: ["geosite:cn", "geosite:geolocation-cn"] },
          { address: "223.5.5.5" }
        ],
        hosts: opts.hostPin || {}
      };
    }
    rules.push({ type: "field", ip: ["geoip:private"], outboundTag: "direct" });
    if (mode === "global") {
      rules.push({ type: "field", network: "tcp,udp", outboundTag: "proxy" });
    } else {
      rules.push({ type: "field", domain: ["geosite:cn", "geosite:geolocation-cn"], outboundTag: "direct" });
      rules.push({ type: "field", ip: ["geoip:cn"], outboundTag: "direct" });
      rules.push({ type: "field", network: "tcp,udp", outboundTag: "proxy" });
    }
    return {
      log: { loglevel: "warning", access: "/dev/null" },
      inbounds,
      outbounds,
      ...(dnsCfg ? { dns: dnsCfg } : {}),
      routing: { domainStrategy: "AsIs", rules }
    };
  }

  return { MARK, parseShare, parseSubscription, buildConfig, clashToOutbound, parseProxy, proxyBlocks };
});
