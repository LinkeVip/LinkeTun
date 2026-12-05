/* LinkeTun 2.1 WebUI · Xray backend */
(() => {
  "use strict";
  const DIR = "/data/adb/linketun";
  const KSU = window.ksu || window.kernelsu || null;
  const $ = (id) => document.getElementById(id);
  const state = {
    tab: "home", running: false, status: "stopped", version: "",
    subs: [], nodes: [], selected: "", current: "",
    nodeGroup: "all", nodeSort: "default", testing: false, testPhase: "", delays: {}, alive: {}, exitGeo: {},
    apps: null, appsLoading: false, appSel: new Set(), appType: "all", appQ: "",
    appMode: "blacklist", ipv6Bypass: false, mode: "rule", logName: "xray", logTimer: null, geo: {}, geoResolving: {}, geoFailed: {}, geoFailedAt: {}, refreshing: false
  };

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function toast(msg) {
    const t = $("toast"); if (!t) return;
    t.textContent = msg; t.classList.add("show");
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), 2200);
  }
  async function sh(cmd) {
    if (!KSU) throw new Error("no ksu");
    const r = await KSU.exec(cmd);
    let out = "";
    if (typeof r === "string") {
      out = r;
      const t = r.trim();
      if (t.charAt(0) === "{") {
        try { const j = JSON.parse(t); if (j && typeof j.stdout === "string") out = j.stdout; } catch (_) {}
      }
    } else if (r && r.stdout != null) out = String(r.stdout);
    return out.replace(/\r/g, "").replace(/\s+$/, "");
  }
  async function shLines(cmd) {
    const M = "<TCNL>";
    const raw = await sh(cmd + " | awk '{printf \"%s" + M + "\", $0}'");
    return raw ? raw.split(M).join("\n") : "";
  }
  function b64(s) { return btoa(unescape(encodeURIComponent(s))); }
  async function writeFile(path, text) {
    await sh("printf '%s' '" + b64(text) + "' | base64 -d > '" + path + "'");
  }
  async function withBusy(btn, fn) {
    if (btn && btn.classList) { btn.classList.add("busy"); btn.disabled = true; }
    try { return await fn(); } finally {
      if (btn && btn.classList) { btn.classList.remove("busy"); btn.disabled = false; }
    }
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function coreStatus() {
    return (await sh("sh " + DIR + "/ctl.sh status")).trim();
  }

  async function startCoreBg() {
    await sh("nohup sh " + DIR + "/ctl.sh resume >/dev/null 2>&1 & echo started");
    await sleep(1200);
    for (let i = 0; i < 20; i++) {
      if (await coreStatus() === "running") return true;
      await sleep(400);
    }
    return false;
  }

  async function restartCoreBg() {
    await sh("nohup sh " + DIR + "/ctl.sh restart >/dev/null 2>&1 & echo started");
    await sleep(1500);
    for (let i = 0; i < 20; i++) {
      if (await coreStatus() === "running") return true;
      await sleep(400);
    }
    return false;
  }

  async function reloadIfRunning() {
    const st = await coreStatus();
    if (st.indexOf("running") >= 0) return await restartCoreBg();
    return true;
  }

  function shq(s) { return "'" + String(s).replace(/'/g, "'\\''") + "'"; }

  async function waitFile(path, timeoutMs) {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      if (await sh("test -s " + shq(path) + " && echo 1") === "1") return true;
      await sleep(400);
    }
    return false;
  }

  async function fetchUrlBg(url, id) {
    const tmp = DIR + "/run/.sub_" + id;
    const hdr = DIR + "/run/.hdr_" + id;
    const done = DIR + "/run/.done_" + id;
    const script = DIR + "/run/.fetch_" + id + ".sh";
    await sh("rm -f " + shq(tmp) + " " + shq(hdr) + " " + shq(done) + " " + shq(script));
    const body = "#!/system/bin/sh\n" +
      "curl -sS -L -m 60 -A 'clash-verge/v2.0.3' -H 'Accept: */*' -D " + shq(hdr) + " -o " + shq(tmp) + " " + shq(url) + "\n" +
      "echo done > " + shq(done) + "\n";
    await writeFile(script, body);
    await sh("chmod 755 " + shq(script));
    await sh("nohup sh " + shq(script) + " >/dev/null 2>&1 & echo started");
    const ok = await waitFile(done, 70000);
    let text = "", ui = "";
    if (ok) {
      text = await shLines("cat " + shq(tmp) + " 2>/dev/null");
      ui = await sh("grep -i '^subscription-userinfo:' " + shq(hdr) + " 2>/dev/null | head -1");
    }
    await sh("rm -f " + shq(tmp) + " " + shq(hdr) + " " + shq(done) + " " + shq(script));
    if (!ok || !text) return null;
    return { text, userinfo: ui ? ui.slice(ui.indexOf(":") + 1).trim() : "" };
  }

  function randomId(prefix) {
    return (prefix || "id") + Math.random().toString(36).slice(2, 10);
  }
  function nodeId(n) {
    let h = 0; const s = String(n.name) + "|" + n.server + "|" + n.port;
    for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    return "n" + Math.abs(h).toString(36);
  }
  function sourceOf(name) {
    const n = state.nodes.find((x) => x.name === name || x.id === name);
    if (!n) return "未知来源";
    const s = state.subs.find((x) => x.id === n.subId);
    return s ? s.name : "手动";
  }
  function activeNodes() {
    return state.nodes.filter((n) => {
      const s = state.subs.find((x) => x.id === n.subId);
      return !s || s.enabled !== false;
    });
  }
  function selectedNode() {
    const list = activeNodes();
    return list.find((n) => n.id === state.selected) || list[0] || null;
  }
  function latencyText(ms) { return ms > 0 ? ms + "ms" : "—"; }
  function latencyClass(ms) { return !ms ? "" : ms < 700 ? "green" : ms < 1500 ? "yellow" : "red"; }

  async function readState() {
    const raw = await shLines("cat " + DIR + "/state.json 2>/dev/null");
    if (!raw) return;
    try {
      const s = JSON.parse(raw);
      state.subs = Array.isArray(s.subscriptions) ? s.subscriptions : [];
      state.nodes = Array.isArray(s.nodes) ? s.nodes : [];
      state.selected = s.selected || "";
      state.appMode = s.appMode === "whitelist" ? "whitelist" : "blacklist";
      state.appSel = new Set(Array.isArray(s.appUids) ? s.appUids : []);
      state.ipv6Bypass = !!s.ipv6Bypass;
      state.mode = ["rule","global","direct"].includes(s.mode) ? s.mode : "rule";
      state.delays = (s.delays && typeof s.delays === "object") ? s.delays : {};
      state.alive = (s.alive && typeof s.alive === "object") ? s.alive : {};
      state.exitGeo = (s.exitGeo && typeof s.exitGeo === "object") ? s.exitGeo : {};
    } catch (_) {}
  }
  async function saveState() {
    const out = {
      version: 2,
      subscriptions: state.subs,
      nodes: state.nodes,
      selected: state.selected,
      appMode: state.appMode,
      appUids: [...state.appSel],
      ipv6Bypass: state.ipv6Bypass,
      mode: state.mode,
      delays: state.delays,
      alive: state.alive,
      exitGeo: state.exitGeo,
      updated: new Date().toISOString()
    };
    await writeFile(DIR + "/state.json", JSON.stringify(out, null, 2));
  }
  async function applyConfig() {
    if (!window.LTXray) { toast("xray.js 未加载"); return false; }
    const list = activeNodes();
    let node = list.find((n) => n.id === state.selected);
    if (!node) { node = list[0]; if (node) state.selected = node.id; }
    if (!node) { toast("还没有节点"); return false; }
    const cfg = window.LTXray.buildConfig(list.map((n) => ({ id: n.id, name: n.name, outbound: n.outbound })), state.selected, { mode: state.mode });
    await writeFile(DIR + "/conf/xray.json", JSON.stringify(cfg, null, 2));
    await writeFile(DIR + "/conf/mode", (state.mode || "rule") + "\n");
    await saveState();
    return true;
  }
  async function refresh() {
    if (state.refreshing) return;
    state.refreshing = true;
    try {
      const st = await sh("sh " + DIR + "/ctl.sh status");
      state.status = st.trim() || "stopped";
      state.running = state.status === "running";
      state.iface = (await sh("cat " + DIR + "/run/iface 2>/dev/null")).trim();
      const _ifl = state.iface ? await sh("ip link show " + state.iface + " 2>/dev/null | head -1") : "";
      state.ifaceUp = !!_ifl && !/NO-CARRIER/.test(_ifl) && !/state DOWN/.test(_ifl);
      if (!state.version) {
        const vraw = await sh("" + DIR + "/bin/xray version 2>/dev/null | head -1");
        const vm = vraw.match(/Xray\s+\d+\.\d+\.\d+/i);
        state.version = vm ? vm[0] : "Xray";
      }
      await readState();
      const n = selectedNode();
      state.current = n ? n.name : "";
      render();
      setTimeout(pollTraffic, 500);
    } catch (_) { render(); } finally { state.refreshing = false; }
  }

  async function pollTraffic() {
    if (!state.running) return;
    const raw = await sh("cat /proc/net/dev 2>/dev/null | awk '/tun0:/{print $2,$10}'");
    const p = raw.trim().split(/\s+/).map(Number);
    if (p.length < 2) return;
    const now = Date.now();
    if (state._tr && state._tr.at) {
      const dt = Math.max((now - state._tr.at) / 1000, 0.5);
      const up = Math.max(0, (p[0] - state._tr.rx) / dt);
      const down = Math.max(0, (p[1] - state._tr.tx) / dt);
      const u = $("upSpeed"), d = $("downSpeed");
      if (u) u.textContent = fmtBytes(up) + "/s";
      if (d) d.textContent = fmtBytes(down) + "/s";
    }
    state._tr = { at: now, rx: p[0], tx: p[1] };
  }
  function fmtBytes(v) {
    if (v < 1024) return Math.round(v) + " B";
    if (v < 1048576) return (v / 1024).toFixed(1) + " KB";
    if (v < 1073741824) return (v / 1048576).toFixed(1) + " MB";
    return (v / 1073741824).toFixed(2) + " GB";
  }
  function flagFor(name, cc) {
    const codeOf = (c) => {
      let k = String(c).toUpperCase();
      if (k === "TW") k = "CN";
      if (k === "UK") k = "GB";
      return k;
    };
    const emoji = (c) => String.fromCodePoint(...codeOf(c).split("").map((x) => 0x1F1E6 + x.charCodeAt(0) - 65));
    if (cc && String(cc).length === 2) return emoji(cc);
    const s = String(name || "");
    const m = s.match(/[\u{1F1E6}-\u{1F1FF}]{2}/u);
    if (m) return m[0];
    const map = { "香港":"HK","台湾":"TW","臺灣":"TW","台灣":"TW","日本":"JP","新加坡":"SG","美国":"US","韩国":"KR","英国":"GB","德国":"DE","法国":"FR","荷兰":"NL","加拿大":"CA","澳大利亚":"AU","澳洲":"AU","印度":"IN","俄罗斯":"RU","土耳其":"TR","阿联酋":"AE","马来西亚":"MY","泰国":"TH","越南":"VN","菲律宾":"PH","印尼":"ID","印度尼西亚":"ID","巴西":"BR","阿根廷":"AR","瑞士":"CH","瑞典":"SE","波兰":"PL","乌克兰":"UA","以色列":"IL","南非":"ZA","澳门":"MO","奥地利":"AT","意大利":"IT","西班牙":"ES","葡萄牙":"PT","比利时":"BE","丹麦":"DK","挪威":"NO","芬兰":"FI","爱尔兰":"IE","捷克":"CZ","罗马尼亚":"RO","立陶宛":"LT","爱沙尼亚":"EE","拉脱维亚":"LV","新西兰":"NZ","智利":"CL","墨西哥":"MX","哥伦比亚":"CO","秘鲁":"PE","埃及":"EG","沙特":"SA","卡塔尔":"QA","科威特":"KW","巴基斯坦":"PK","孟加拉":"BD","斯里兰卡":"LK","尼泊尔":"NP","柬埔寨":"KH","缅甸":"MM","老挝":"LA","文莱":"BN","蒙古":"MN","哈萨克斯坦":"KZ" };
    for (const k of Object.keys(map)) if (s.includes(k)) return emoji(map[k]);
    const CC2 = "HK TW JP SG US KR GB UK DE FR NL CA AU RU TR AE MY TH VN PH ID BR AR CH SE PL UA IL ZA MO AT IT ES PT BE DK NO FI IE CZ RO LT EE LV NZ CL MX CO PE EG SA QA KW PK BD LK NP KH MM LA BN MN KZ".split(" ");
    const C2 = (s.toUpperCase().match(/(?:^|[^A-Z])[A-Z]{2}(?=[^A-Z]|$)/g) || []).map((x) => x.replace(/[^A-Z]/g, ""));
    for (const q of C2) {
      if (CC2.indexOf(q) < 0) continue;
      return emoji(q);
    }
    return "🌐";
  }

  function geoType(g) {
    if (!g) return "";
    const s = ((g.isp || "") + " " + (g.org || "") + " " + (g.as || "")).toLowerCase();
    return /alibaba|aws|amazon|google|microsoft|azure|tencent|cloudflare|vultr|digitalocean|linode|hetzner|ovh|oracle|colocrossing|m247|leaseweb|choopa/.test(s) ? "机房 / 广播" : "疑似原生 / 家宽";
  }
  async function geoFetch(n) {
    if (state.running && state.mode !== "direct") {
      const raw = await sh("/system/bin/curl -x socks5h://127.0.0.1:1080 -sS -m 6 https://ipinfo.io/json 2>/dev/null");
      try {
        const j = JSON.parse(raw);
        if (j && j.ip && j.country) {
          const names = { HK:"中国香港", JP:"日本", US:"美国", SG:"新加坡", TW:"中国台湾", KR:"韩国", GB:"英国", DE:"德国", NL:"荷兰", CA:"加拿大", AU:"澳大利亚", FR:"法国", IN:"印度", RU:"俄罗斯", TR:"土耳其", AE:"阿联酋", MY:"马来西亚", TH:"泰国", VN:"越南", PH:"菲律宾", ID:"印度尼西亚", BR:"巴西", CH:"瑞士", SE:"瑞典", PL:"波兰", UA:"乌克兰", IL:"以色列", ZA:"南非", MO:"中国澳门" };
          return { ip: j.ip, country: names[j.country] || j.country, cc: j.country, isp: j.org, org: j.org, as: "", city: j.city };
        }
      } catch (_) {}
    }
    try {
      const w = await fetch("https://ipinfo.io/json").then((r) => r.json());
      if (w && w.ip && w.country) {
        const names = { HK:"中国香港", JP:"日本", US:"美国", SG:"新加坡", TW:"中国台湾", KR:"韩国", GB:"英国", DE:"德国", NL:"荷兰", CA:"加拿大", AU:"澳大利亚", FR:"法国", IN:"印度", RU:"俄罗斯", TR:"土耳其", AE:"阿联酋", MY:"马来西亚", TH:"泰国", VN:"越南", PH:"菲律宾", ID:"印度尼西亚", BR:"巴西", CH:"瑞士", SE:"瑞典", PL:"波兰", UA:"乌克兰", IL:"以色列", ZA:"南非", MO:"中国澳门" };
        return { ip: w.ip, country: names[w.country] || w.country, cc: w.country, isp: w.org, org: w.org, as: ((w.org || "").match(/^AS\d+/) || [""])[0], city: w.city };
      }
    } catch (_) {}
    try {
      const d = await fetch("https://dns.google/resolve?name=" + encodeURIComponent(n.server) + "&type=A").then((r) => r.json());
      const ip = (d.Answer || []).find((a) => a.type === 1)?.data;
      if (!ip) return null;
      const j = await fetch("https://ipapi.co/" + encodeURIComponent(ip) + "/json/").then((r) => r.json());
      if (!j || j.error) return null;
      return { ip, country: j.country_name, cc: j.country_code, isp: j.org, org: j.org, as: j.asn };
    } catch (_) { return null; }
  }

  async function resolveGeo(n) {
    if (!n || state.geo[n.id] || state.geoResolving[n.id]) return;
    if (state.geoFailed[n.id] && Date.now() - (state.geoFailedAt[n.id] || 0) < 60000) return;
    state.geoResolving[n.id] = true;
    const gf = await geoFetch(n);
    if (gf) { state.geo[n.id] = gf; state.geoResolving[n.id] = false; render(); return; }
    const out = DIR + "/run/.geo_" + n.id + ".json";
    const done = DIR + "/run/.geo_" + n.id + ".done";
    const script = DIR + "/run/.geo_" + n.id + ".sh";
    const body = "#!/system/bin/sh\n" +
      "S=" + shq(n.server) + "\n" +
      "curl -sS -m 8 \"http://ip-api.com/json/$S?fields=status,country,countryCode,isp,org,as,query\" > " + shq(out) + "\n" +
      "echo done > " + shq(done) + "\n";
    await writeFile(script, body);
    await sh("chmod 755 " + shq(script));
    await sh("nohup sh " + shq(script) + " >/dev/null 2>&1 & echo started");
    const finished = await waitFile(done, 12000);
    let raw = "";
    if (finished) raw = await sh("cat " + shq(out) + " 2>/dev/null");
    await sh("rm -f " + shq(out) + " " + shq(done) + " " + shq(script));
    if (raw) {
      try {
        const j = JSON.parse(raw);
        if (j.status === "success") {
          state.geo[n.id] = { ip: j.query || (/^\d+\.\d+\.\d+\.\d+$/.test(n.server) ? n.server : ""), country: j.country, cc: j.countryCode, isp: j.isp, org: j.org, as: j.as };
        }
      } catch (_) {}
    }
    if (!state.geo[n.id]) { state.geoFailed[n.id] = true; state.geoFailedAt[n.id] = Date.now(); }
    state.geoResolving[n.id] = false;
    render();
  }
  function renderStatus() {
    const pill = $("statusPill"), text = $("statusText");
    if (!pill || !text) return;
    const paused = state.running && state.mode === "direct";
    if (paused) { pill.className = "status-pill paused"; text.textContent = "已暂停"; }
    else if (state.running) { pill.className = "status-pill on"; text.textContent = "运行中"; }
    else if (state.status === "xray-only") { pill.className = "status-pill paused"; text.textContent = "Xray 运行"; }
    else { pill.className = "status-pill"; text.textContent = "未运行"; }
  }
  function setTitle(title, sub) { $("pageTitle").textContent = title; $("pageSub").textContent = sub; }
  function render() {
    renderStatus();
    document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.tab === state.tab));
    const v = $("view");
    if (state.tab === "home") { setTitle("概览", state.version || "Xray-core"); renderHome(v); }
    else if (state.tab === "nodes") { setTitle("节点", "按订阅分组"); renderNodes(v); }
    else if (state.tab === "subs") { setTitle("订阅", state.subs.length + " 个订阅"); renderSubs(v); }
    else { setTitle("规则", "分应用 / IPv6"); renderRules(v); }
  }

  function renderHome(v) {
    const n = selectedNode();
    const lat = n ? state.delays[n.id] : 0;
    const g = n ? state.geo[n.id] : null;
    const paused = state.running && state.mode === "direct";
    const seg = (m, label) => `<button class="seg-item ${state.mode === m ? "on" : ""}" onclick="window.__setMode('${m}',this)">${label}</button>`;
    v.innerHTML = `
      <section class="card hero">
        <div class="orb ${paused ? "paused" : state.running ? "on" : ""}" onclick="window.__toggle(this)">
          <div><div class="lv">${paused ? "⏸" : state.running ? "🛡" : "⏻"}</div><div class="lbl">${paused ? "已暂停" : state.running ? "已连接" : "未连接"}</div></div>
        </div>
        <div class="hero-state">${!state.running ? "内核未运行" : paused ? "内核运行中 · 流量直连" : "正在接管全部流量"}</div>
        <div class="hero-sub">${state.running ? "TUN · 已接管" : "点击圆环启动"}</div>
        <div class="segment">${seg("rule","规则")}${seg("global","全局")}${seg("direct","直连")}</div>
      </section>

      <div class="stats">
        <div class="stat"><div class="k"><span class="up">↑</span> 上传</div><div class="v up" id="upSpeed">—</div><div class="t">累计 <span id="upTotal">0 B</span></div></div>
        <div class="stat"><div class="k"><span class="down">↓</span> 下载</div><div class="v down" id="downSpeed">—</div><div class="t">累计 <span id="downTotal">0 B</span></div></div>
      </div>

      <section class="card">
        <div class="card-title"><div class="t">当前节点</div><div class="row" style="gap:6px"><div class="badge ${latencyClass(lat)}" style="cursor:pointer" title="点击刷新当前节点延迟" onclick="window.__refreshLatency(this)">${latencyText(lat)}</div><button class="icon-btn small" title="刷新节点信息" onclick="window.__refreshGeo(this)">↻</button></div></div>
        <div class="node-head">
          <div class="flag">${n ? flagFor(n.name, g && g.cc) : "🌐"}</div>
          <div class="grow"><div class="node-name">${esc(n ? n.name : "未选择")}</div><div class="node-meta">${esc(n ? String(n.type).toLowerCase() + " · " + sourceOf(n.name) : "还没有节点")}</div></div>
        </div>
        <div class="divider"></div>
        <div class="kv">
          <div class="k">IP 地址</div><div class="v mono">${esc(n ? n.server : "—")}${n ? ":" + esc(n.port) : ""}</div>
          <div class="k">出口 IP</div><div class="v mono">${esc(g && g.ip ? g.ip : "—")}</div>
          <div class="k">归属地</div><div class="v">${g ? flagFor(n.name, g.cc) + " " + esc(g.country || "—") : state.geoFailed[n && n.id] ? "查询失败 <button class=\"link\" onclick=\"window.__geoRetry()\">重试</button>" : "查询中…"}</div>
          <div class="k">ISP</div><div class="v">${esc(g && g.isp || "—")}</div>
          <div class="k">ASN</div><div class="v mono">${esc(g && g.as || "—")}</div>
          <div class="k">IP 类型</div><div class="v">${g ? esc(geoType(g)) : "—"}</div>
          <div class="k">来源</div><div class="v">${esc(n ? sourceOf(n.name) : "—")}</div>
        </div>
      </section>

      <section class="card">
        <div class="card-title"><div class="t">快捷操作</div><div class="s">立即生效</div></div>
        <div class="quick-actions">
          <button class="btn ghost" onclick="window.__speedTest(this)">测速</button>
          <button class="btn ghost" onclick="window.__restart(this)">重启内核</button>
          <button class="btn ghost" onclick="window.__updateCore(this)">更新内核</button>
        </div>
      </section>`;
    if (n && !g && !state.geoFailed[n.id]) resolveGeo(n);
  }

  function groups() {
    const map = {};
    for (const n of activeNodes()) {
      const s = sourceOf(n.name);
      (map[s] = map[s] || []).push(n);
    }
    return Object.keys(map).sort().map((s) => {
      const arr = map[s].slice();
      if (state.nodeSort === "latency") arr.sort((a, b) => ((state.delays[a.id] || 1e9) - (state.delays[b.id] || 1e9)));
      else if (state.nodeSort === "name") arr.sort((a, b) => a.name.localeCompare(b.name, "zh-Hans-CN"));
      return { source: s, nodes: arr };
    });
  }
  function nodeRow(n) {
    const d = state.delays[n.id] || 0;
    const sel = n.id === state.selected;
    const key = encodeURIComponent(n.id);
    return `<div class="node-row ${sel ? "sel" : ""}" onclick="window.__select('${key}',this)">
      <div class="flag">${flagFor(n.name, state.exitGeo[n.id] && state.exitGeo[n.id].cc)}</div>
      <div class="grow"><div class="nm">${esc(n.name)}</div><div class="sb">${esc(String(n.type).toUpperCase())} · ${esc(n.server)}:${esc(n.port)}</div></div>
      <div class="ms ${d && d < 700 ? "up" : d && d < 1500 ? "y" : d ? "r" : ""}">${state.testing && state.testPhase === "tcp" ? '<span class="mini-spin"></span>' : latencyText(d)}</div>
      <div class="check ${sel ? "on" : ""}">${sel ? "✓" : ""}</div>
    </div>`;
  }
  function renderNodes(v) {
    const gs = groups();
    const chosen = state.nodeGroup || "all";
    const show = chosen === "all" ? gs : gs.filter((g) => g.source === chosen);
    const total = activeNodes().length;
    v.innerHTML = `
      <section class="card">
        <div class="row between" style="align-items:flex-start">
          <div class="grow"><div class="node-name" style="font-size:14px">Xray 节点</div><div class="muted" style="margin-top:3px">${gs.length} 个订阅组 · ${total} 个节点</div></div>
          <button class="btn small" id="speedAllBtn" onclick="window.__speedTest(this)">测速全部</button>
        </div>
        <div class="chips" style="margin-top:12px">
          <button class="chip ${chosen === "all" ? "on" : ""}" onclick="window.__group('all')">全部 ${total}</button>
          ${gs.map((g) => `<button class="chip ${chosen === g.source ? "on" : ""}" onclick="window.__group('${encodeURIComponent(g.source).replace(/'/g, "%27")}')">${esc(g.source)} ${g.nodes.length}</button>`).join("")}
        </div>
        <div class="chips" style="margin-top:8px">
          <button class="chip ${state.nodeSort === "default" ? "on" : ""}" onclick="window.__sort('default')">默认</button>
          <button class="chip ${state.nodeSort === "latency" ? "on" : ""}" onclick="window.__sort('latency')">按延迟</button>
          <button class="chip ${state.nodeSort === "name" ? "on" : ""}" onclick="window.__sort('name')">按名称</button>
        </div>
      </section>
      <section class="card tight"><div class="list scroll">
        ${show.length ? show.map((g) => `<div class="group-head"><span>${esc(g.source)}</span><span>${g.nodes.length}</span></div>${g.nodes.map(nodeRow).join("")}`).join("") : `<div class="empty">还没有节点，先去订阅页添加</div>`}
      </div></section>
      <div class="muted" style="text-align:center;margin-top:4px">切换节点会重写 Xray 配置并重启内核。</div>`;
  }

  function parseUserinfo(raw) {
    const o = { upload: 0, download: 0, total: 0, expire: 0 };
    String(raw || "").split(";").forEach((part) => {
      const i = part.indexOf("=");
      if (i < 0) return;
      const k = part.slice(0, i).trim().toLowerCase();
      const v = Number(part.slice(i + 1)) || 0;
      if (k === "upload") o.upload = v;
      else if (k === "download") o.download = v;
      else if (k === "total") o.total = v;
      else if (k === "expire") o.expire = v;
    });
    const used = o.upload + o.download;
    const remain = o.total > 0 ? Math.max(0, o.total - used) : 0;
    const traffic = o.total > 0 ? (fmtBytes(remain) + " / " + fmtBytes(o.total)) : "";
    let expire = "";
    if (o.expire > 0) {
      const d = new Date(o.expire * 1000);
      expire = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    }
    return { traffic, expire };
  }

  function renderSubs(v) {
    v.innerHTML = `
      <section class="card">
        <div class="card-title"><div><div class="t">订阅</div><div class="s">${state.subs.length} 个订阅 · ${state.nodes.length} 个节点</div></div><button class="btn small" onclick="window.__openAdd()">+ 添加</button></div>
        <div class="summary">
          <div class="item"><div class="n">${state.subs.length}</div><div class="l">订阅数</div></div>
          <div class="item"><div class="n">${activeNodes().length}</div><div class="l">节点数</div></div>
          <div class="item"><div class="n" style="font-size:13px">${state.subs.map((s) => s.updated || "").filter(Boolean).sort().pop() || "—"}</div><div class="l">最后更新</div></div>
        </div>
      </section>
      ${state.subs.length ? state.subs.map((s) => {
        const count = state.nodes.filter((n) => n.subId === s.id).length;
        const ui = parseUserinfo(s.userinfo);
        return `<section class="sub-card">
          <div class="top"><div class="grow"><div class="name">${esc(s.name)}</div><div class="url">${esc(s.url)}</div></div><span class="badge ${s.kind === "share" ? "blue" : ""}">${s.kind === "share" ? "分享链接" : "Clash 订阅"}</span></div>
          <div class="meta"><span>${count} 个节点</span><span>更新 ${esc(s.updated || "—")}</span></div>
          <div class="muted" style="margin-top:6px">流量 剩余 ${ui.traffic ? esc(ui.traffic) : "—"}</div>
          <div class="muted">到期 ${ui.expire ? esc(ui.expire) : "—"}</div>
          <div class="actions"><div class="muted">${ui.traffic ? "" : "源未返回流量信息"}</div><div class="right">
            <button class="btn ghost small" onclick="window.__updateSub('${s.id}',this)">更新</button>
            <button class="btn ghost small" onclick="window.__toggleSub('${s.id}',this)">${s.enabled === false ? "启用" : "禁用"}</button>
            <button class="btn ghost small" onclick="window.__renameSub('${s.id}')">重命名</button>
            <button class="btn ghost small" onclick="window.__deleteSub('${s.id}')">删除</button>
          </div></div>
        </section>`;
      }).join("") : `<div class="card"><div class="empty">还没有订阅</div></div>`}
      <section class="card"><button class="btn ghost" onclick="window.__updateAll(this)">立即更新全部</button></section>`;
  }

  function renderRules(v) {
    const arr = appRows();
    const whitelist = state.appMode === "whitelist";
    v.innerHTML = `
      <section class="card">
        <div class="card-title"><div><div class="t">IPv6</div><div class="s">绕过 TUN</div></div><div class="switch ${state.ipv6Bypass ? "on" : ""}" onclick="window.__toggleIpv6()"></div></div>
        <div class="muted">开启后 IPv6 直连，不进入 Xray。</div>
      </section>
      <section class="card">
        <div class="card-title"><div><div class="t">Geo 数据库</div><div class="s">geoip.dat / geosite.dat</div></div><button class="btn small" onclick="window.__updateGeo(this)">更新</button></div>
        <div class="muted">更新后自动重启 Xray；旧文件保留 .bak。</div>
      </section>
      <section class="card">
        <div class="card-title"><div><div class="t">${whitelist ? "白名单模式" : "黑名单模式"}</div><div class="s">${whitelist ? "只有选中的应用走代理" : "选中的应用直连"}</div></div><div class="switch ${whitelist ? "on" : ""}" onclick="window.__toggleAppMode()"></div></div>
        <div class="muted">规则模式按 UID 生效；全局/直连模式会忽略应用名单。</div>
        <div class="row" style="margin-top:12px"><button class="btn" style="width:100%" onclick="window.__saveApps(this)">保存并应用</button></div>
      </section>
      <section class="card">
        <div class="card-title"><div><div class="t">应用名单</div><div class="s">已选 ${state.appSel.size} 个</div></div><div class="row"><button class="btn ghost small" onclick="window.__allApps(this)">全选</button><button class="btn ghost small" onclick="window.__clearApps(this)">清空</button></div></div>
        <div class="chips">
          <button class="chip ${state.appType === "all" ? "on" : ""}" onclick="window.__appType('all')">全部 ${state.apps ? state.apps.length : 0}</button>
          <button class="chip ${state.appType === "user" ? "on" : ""}" onclick="window.__appType('user')">用户 ${state.apps ? state.apps.filter((a) => !a.system).length : 0}</button>
          <button class="chip ${state.appType === "system" ? "on" : ""}" onclick="window.__appType('system')">系统 ${state.apps ? state.apps.filter((a) => a.system).length : 0}</button>
        </div>
        <div style="margin-top:10px"><input class="search" id="appSearch" placeholder="搜索应用名 / 包名" value="${esc(state.appQ)}"></div>
        <div class="list scroll" style="margin-top:10px">${arr.length ? arr.map((a) => {
          const on = state.appSel.has(a.uid);
          return `<div class="node-row ${on ? "sel" : ""}" onclick="window.__appToggle(${a.uid})"><div class="flag" style="font-size:15px">${esc((a.label || a.pkg).slice(0, 1).toUpperCase())}</div><div class="grow"><div class="nm">${esc(a.label || a.pkg)}</div><div class="sb">${esc(a.pkg)} · uid ${a.uid}</div></div><div class="check ${on ? "on" : ""}">${on ? "✓" : ""}</div></div>`;
        }).join("") : `<div class="empty">${state.appsLoading ? "加载中…" : "没有应用"}</div>`}</div>
      </section>`;
    const inp = $("appSearch");
    if (inp) inp.addEventListener("input", (e) => { state.appQ = e.target.value; render(); const el = $("appSearch"); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } });
  }

  function appRows() {
    let arr = state.apps || [];
    if (state.appType === "user") arr = arr.filter((a) => !a.system);
    if (state.appType === "system") arr = arr.filter((a) => a.system);
    const q = (state.appQ || "").toLowerCase();
    if (q) arr = arr.filter((a) => (a.label || "").toLowerCase().includes(q) || a.pkg.toLowerCase().includes(q));
    return arr.slice().sort((a, b) => (state.appSel.has(b.uid) ? 1 : 0) - (state.appSel.has(a.uid) ? 1 : 0) || (a.label || a.pkg).localeCompare(b.label || b.pkg, "zh-Hans-CN"));
  }
  async function loadApps() {
    if (state.apps || state.appsLoading) return;
    state.appsLoading = true;
    try {
      let out = [];
      if (KSU && KSU.listPackages && KSU.getPackagesInfo) {
        try {
          const names = JSON.parse(KSU.listPackages("all"));
          const info = JSON.parse(KSU.getPackagesInfo(JSON.stringify(names)));
          out = (info || []).filter((x) => x && x.packageName && Number(x.uid) > 0).map((x) => ({ pkg: x.packageName, uid: Number(x.uid), label: x.appLabel || "", system: !!x.isSystem }));
        } catch (_) {}
      }
      if (!out.length) {
        const raw = await sh("pm list packages -U 2>/dev/null | awk '{printf \"%s;\", $0}'");
        const re = /package:([^\s;]+)\s+uid:(\d+)/g; let m;
        while ((m = re.exec(raw)) !== null) out.push({ pkg: m[1], uid: Number(m[2]) || 0, label: "", system: false });
      }
      state.apps = out.sort((a, b) => (a.label || a.pkg).localeCompare(b.label || b.pkg, "zh-Hans-CN"));
    } catch (_) { state.apps = []; }
    state.appsLoading = false;
    render();
  }

  function openSheet(html) {
    const s = $("sheet"), b = $("sheetBackdrop");
    s.innerHTML = `<div class="sheet-handle"></div>` + html + `<div style="margin-top:14px"><button class="btn ghost" style="width:100%" onclick="window.__closeSheet()">关闭</button></div>`;
    s.hidden = false; b.hidden = false;
  }
  function closeSheet() {
    if (state.logTimer) { clearInterval(state.logTimer); state.logTimer = null; }
    $("sheet").hidden = true; $("sheetBackdrop").hidden = true;
  }

  async function parseClashNodes(text) {
    const nodes = window.LTXray.parseSubscription(text);
    return nodes.map((n) => Object.assign({}, n, { id: nodeId(n) }));
  }
  async function fetchUrl(url, id) { return fetchUrlBg(url, id); }

  function openAdd() {
    openSheet(`<div class="sheet-title">添加订阅</div><div class="sheet-sub">Clash 订阅或分享链接</div>
      <div class="sheet-row" style="display:block"><input class="search" id="subUrl2" placeholder="https://... 或 vless://..."></div>
      <div class="sheet-row" style="display:block"><input class="search" id="subName2" placeholder="备注名（可选）"></div>
      <div style="margin-top:16px"><button class="btn" style="width:100%" onclick="window.__addSub(this)">添加</button></div>`);
  }
  async function addSub(btn) {
    const url = ($("subUrl2") && $("subUrl2").value || "").trim();
    const name = ($("subName2") && $("subName2").value || "").trim() || ("订阅 " + Date.now().toString().slice(-4));
    if (!/^(https?|vless|vmess|trojan|ss):\/\//i.test(url)) { toast("链接格式不支持"); return; }
    const id = randomId("s");
    await withBusy(btn, async () => {
      let nodes = [], userinfo = "", kind = "share";
      if (/^https?:\/\//i.test(url)) {
        kind = "clash";
        const r = await fetchUrl(url, id);
        if (!r) { toast("下载失败"); return; }
        nodes = await parseClashNodes(r.text); userinfo = r.userinfo;
      } else {
        const n = window.LTXray.parseShare(url);
        if (n) nodes = [Object.assign({}, n, { id: nodeId(n) })];
      }
      if (!nodes.length) { toast("没有解析到节点"); return; }
      nodes.forEach((n) => n.subId = id);
      state.subs.push({ id, name: name.replace(/\|/g, "｜"), url, kind, enabled: true, updated: new Date().toISOString().slice(0, 16).replace("T", " "), userinfo });
      state.nodes.push(...nodes);
      if (!state.selected) state.selected = nodes[0].id;
      await saveState(); await applyConfig(); await reloadIfRunning(); closeSheet(); toast("已添加 " + nodes.length + " 个节点"); await refresh();
    });
  }
  async function updateSub(id, btn) {
    const s = state.subs.find((x) => x.id === id); if (!s) return;
    await withBusy(btn, async () => {
      let nodes, userinfo = s.userinfo || "";
      if (s.kind === "clash") {
        const r = await fetchUrl(s.url, id);
        if (!r) { toast("更新失败"); return; }
        nodes = await parseClashNodes(r.text); userinfo = r.userinfo;
      } else {
        const n = window.LTXray.parseShare(s.url); nodes = n ? [Object.assign({}, n, { id: nodeId(n) })] : [];
      }
      if (!nodes.length) { toast("没有解析到节点"); return; }
      nodes.forEach((n) => n.subId = id);
      const oldIds = state.nodes.filter((n) => n.subId === id).map((n) => n.id).sort().join(",");
      const newIds = nodes.map((n) => n.id).sort().join(",");
      const oldSelected = state.selected;
      state.nodes = state.nodes.filter((n) => n.subId !== id).concat(nodes);
      if (!state.nodes.find((n) => n.id === oldSelected)) state.selected = nodes[0].id;
      s.updated = new Date().toISOString().slice(0, 16).replace("T", " "); s.userinfo = userinfo;
      await saveState();
      const okCfg = await applyConfig();
      if (!okCfg) { toast("配置写入失败"); return; }
      if (oldIds !== newIds) {
        const ok = await reloadIfRunning();
        if (!ok) { toast("节点已更新，但内核重启失败"); await refresh(); return; }
      }
      toast("已更新 " + nodes.length + " 个节点"); await refresh();
    });
  }
  async function toggleSub(id, btn) {
    const s = state.subs.find((x) => x.id === id); if (!s) return;
    await withBusy(btn, async () => { s.enabled = s.enabled === false; await saveState(); await applyConfig(); await reloadIfRunning(); toast(s.enabled ? "已启用" : "已禁用"); await refresh(); });
  }
  async function deleteSub(id) {
    const s = state.subs.find((x) => x.id === id); if (!s) return;
    openSheet(`<div class="sheet-title">删除订阅？</div><div class="sheet-sub">${esc(s.name)}</div><div class="row" style="margin-top:16px"><button class="btn ghost" style="flex:1" onclick="window.__closeSheet()">取消</button><button class="btn danger" style="flex:1" onclick="window.__confirmDelete('${id}',this)">删除</button></div>`);
  }
  async function confirmDelete(id, btn) {
    await withBusy(btn, async () => {
      state.subs = state.subs.filter((x) => x.id !== id);
      state.nodes = state.nodes.filter((n) => n.subId !== id);
      if (!state.nodes.find((n) => n.id === state.selected)) state.selected = state.nodes[0] ? state.nodes[0].id : "";
      await saveState(); await applyConfig(); await reloadIfRunning(); closeSheet(); toast("已删除"); await refresh();
    });
  }
  async function updateAll(btn) {
    await withBusy(btn, async () => {
      const oldIds = state.nodes.map((n) => n.id).sort().join(",");
      for (const s of state.subs) {
        if (s.enabled === false) continue;
        if (s.kind === "clash") {
          const r = await fetchUrl(s.url, s.id); if (!r) continue;
          const ns = await parseClashNodes(r.text); if (!ns.length) continue;
          ns.forEach((n) => n.subId = s.id);
          state.nodes = state.nodes.filter((n) => n.subId !== s.id).concat(ns);
          s.updated = new Date().toISOString().slice(0, 16).replace("T", " "); s.userinfo = r.userinfo;
        }
      }
      const newIds = state.nodes.map((n) => n.id).sort().join(",");
      await saveState();
      const okCfg = await applyConfig();
      if (!okCfg) { toast("配置写入失败"); return; }
      if (oldIds !== newIds) {
        const ok = await reloadIfRunning();
        if (!ok) { toast("订阅已更新，但内核重启失败"); await refresh(); return; }
      }
      toast("已更新全部"); await refresh();
    });
  }
  function openRename(id) {
    const s = state.subs.find((x) => x.id === id); if (!s) return;
    openSheet(`<div class="sheet-title">重命名订阅</div><div class="sheet-row" style="display:block"><input class="search" id="renameSub" value="${esc(s.name)}"></div><div style="margin-top:16px"><button class="btn" style="width:100%" onclick="window.__doRename('${id}',this)">保存</button></div>`);
  }
  async function doRename(id, btn) {
    const s = state.subs.find((x) => x.id === id); const v = ($("renameSub") && $("renameSub").value || "").trim();
    if (!s || !v) { toast("名称不能为空"); return; }
    await withBusy(btn, async () => { s.name = v.replace(/\|/g, "｜"); await saveState(); closeSheet(); toast("已重命名"); await refresh(); });
  }

  async function selectNode(encoded, row) {
    const id = decodeURIComponent(encoded);
    if (id === state.selected) { toast("已经是当前节点"); return; }
    state.selected = id;
    state.current = (selectedNode() || {}).name || "";
    render();
    await withBusy(row, async () => {
      const ok = await applyConfig();
      if (!ok) { render(); return; }
      if (state.running) {
        const restarted = await restartCoreBg();
        const st = await coreStatus();
        state.status = st || (restarted ? "running" : "stopped");
        state.running = state.status === "running";
        if (!state.running) toast("内核重启未确认，稍后可在概览检查");
      }
      render();
      toast("已切换到 " + state.current);
    });
  }
  async function restartCore(btn) {
    await withBusy(btn, async () => { await applyConfig(); await restartCoreBg(); toast("已重启"); await refresh(); });
  }
  async function speedTest(btn) {
    if (state.testing) return;
    const list = activeNodes();
    if (!list.length) { toast("还没有节点"); return; }
    state.testing = true; state.testPhase = "proxy"; state.alive = {}; render();
    const live = $("speedAllBtn");
    if (live) { live.classList.add("busy"); live.disabled = true; }
    const stamp = Date.now();
    const out = DIR + "/run/.speed_" + stamp + ".out";
    const script = DIR + "/run/.speed_" + stamp + ".sh";
    const cfgPath = DIR + "/run/.speed_" + stamp + ".json";
    const logPath = DIR + "/run/.speed_" + stamp + ".log";
    const geoDir = DIR + "/run/.exit_" + stamp;
    const iface = (await sh("cat " + DIR + "/run/iface 2>/dev/null")).trim() || "wlan0";
    const tcpOut = DIR + "/run/.tcp_" + stamp + ".out";
    const tcpScript = DIR + "/run/.tcp_" + stamp + ".sh";
    const tcpLines = ["#!/system/bin/sh", ": > " + shq(tcpOut)];
    let tb = 0;
    list.forEach((n) => {
      tcpLines.push("( tc=$(/system/bin/curl --interface " + shq(iface) + " --connect-timeout 3 --max-time 3 -sS -o /dev/null -w '%{time_connect}' https://" + n.server + ":" + n.port + " 2>/dev/null); echo \"" + n.id + " ${tc:-0}\" >> " + shq(tcpOut) + " ) &");
      tb++;
      if (tb % 8 === 0) tcpLines.push("wait");
    });
    tcpLines.push("wait");
    await writeFile(tcpScript, tcpLines.join("\n") + "\n");
    await sh("chmod 755 " + shq(tcpScript));
    await sh("nohup sh " + shq(tcpScript) + " >/dev/null 2>&1 & echo started");
    for (let i = 0; i < 40; i++) {
      await sleep(250);
      const tt = await shLines("cat " + shq(tcpOut) + " 2>/dev/null");
      if (tt.split("\n").filter(Boolean).length >= list.length) break;
    }
    const tcpTxt = await shLines("cat " + shq(tcpOut) + " 2>/dev/null");
    for (const line of tcpTxt.split("\n")) {
      const p = line.trim().split(/\s+/);
      if (p.length >= 2) state.delays[p[0]] = Math.round((parseFloat(p[1]) || 0) * 1000);
    }
    await saveState();
    render();
    const inbounds = [], outbounds = [], rules = [];
    list.forEach((n, i) => {
      const port = 22000 + i;
      inbounds.push({ tag: "tin" + i, listen: "127.0.0.1", port, protocol: "socks", settings: { auth: "noauth", udp: false } });
      const ob = JSON.parse(JSON.stringify(n.outbound)); ob.tag = "tout" + i;
      ob.streamSettings = ob.streamSettings || {};
      ob.streamSettings.sockopt = ob.streamSettings.sockopt || {};
      ob.streamSettings.sockopt.interface = iface;
      ob.streamSettings.sockopt.mark = 0x800000;
      outbounds.push(ob);
      rules.push({ type: "field", inboundTag: ["tin" + i], outboundTag: "tout" + i });
    });
    const testCfg = { log: { loglevel: "warning" }, inbounds, outbounds, routing: { domainStrategy: "AsIs", rules } };
    let pid = "";
    try {
      await sh("mkdir -p " + shq(geoDir));
      await writeFile(cfgPath, JSON.stringify(testCfg, null, 2));
      const lines = ["#!/system/bin/sh", ": > " + shq(out)];
      let batch = 0;
      list.forEach((n, i) => {
        const port = 22000 + i;
        lines.push("( t0=$(date +%s%3N); code=$(/system/bin/curl -x socks5h://127.0.0.1:" + port + " -sS -m 6 -o " + shq(geoDir + "/" + n.id + ".json") + " -w '%{http_code}' https://ipinfo.io/json 2>/dev/null); t1=$(date +%s%3N); echo \"" + n.id + " $code $((t1-t0))\" >> " + shq(out) + " ) &");
        batch++;
        if (batch % 8 === 0) lines.push("wait");
      });
      lines.push("wait");
      await writeFile(script, lines.join("\n") + "\n");
      await sh("chmod 755 " + shq(script));
      const started = await sh("XRAY_LOCATION_ASSET=" + shq(DIR + "/geo") + " setsid " + shq(DIR + "/bin/xray") + " run -c " + shq(cfgPath) + " >>" + shq(logPath) + " 2>&1 & echo $!");
      pid = (started.match(/\d+/) || [""])[0];
      await sleep(1500);
      await sh("nohup sh " + shq(script) + " >/dev/null 2>&1 & echo started");
      for (let i = 0; i < 300; i++) {
        await sleep(500);
        const txt = await shLines("cat " + shq(out) + " 2>/dev/null");
        if (txt.split("\n").filter(Boolean).length >= list.length) break;
      }
      const txt = await shLines("cat " + shq(out) + " 2>/dev/null");
      for (const line of txt.split("\n")) {
        const p = line.trim().split(/\s+/);
        if (p.length >= 3) {
          state.alive[p[0]] = p[1] === "200";
        }
      }
      for (const n of list) {
        const raw = await shLines("cat " + shq(geoDir + "/" + n.id + ".json") + " 2>/dev/null");
        try {
          const j = JSON.parse(raw);
          if (j && j.country) state.exitGeo[n.id] = { ip: j.ip, cc: j.country, country: j.country, isp: j.org, org: j.org, as: ((j.org || "").match(/^AS\d+/) || [""])[0] };
        } catch (_) {}
      }
      await saveState();
      toast("测速完成");
    } finally {
      if (pid) {
        const cmdline = await sh("cat /proc/" + pid + "/cmdline 2>/dev/null");
        if (cmdline.indexOf(".speed_" + stamp) >= 0) await sh("kill -9 " + pid + " 2>/dev/null");
      }
      state.testing = false; state.testPhase = "";
      render();
      await sh("rm -rf " + shq(geoDir) + "; rm -f " + shq(script) + " " + shq(out) + " " + shq(cfgPath) + " " + shq(logPath) + " " + shq(tcpScript) + " " + shq(tcpOut));
    }
  }

  async function refreshLatency(el) {
    const n = selectedNode();
    if (!n) { toast("还没有节点"); return; }
    await withBusy(el, async () => {
      const t0 = Date.now();
      const ok = await sh("nc -w 2 -z " + shq(n.server) + " " + shq(n.port) + " >/dev/null 2>&1 && echo 1");
      const ms = ok === "1" ? (Date.now() - t0) : 0;
      state.delays[n.id] = ms;
      await saveState();
      render();
      toast(ms ? "当前节点延迟 " + ms + "ms" : "当前节点不可达");
    });
  }

  async function refreshGeo(el) {
    const n = selectedNode();
    if (!n) { toast("还没有节点"); return; }
    await withBusy(el, async () => {
      delete state.geo[n.id];
      delete state.geoFailed[n.id];
      delete state.geoFailedAt[n.id];
      delete state.geoResolving[n.id];
      render();
      await resolveGeo(n);
      toast("节点信息已刷新");
    });
  }

  async function geoRetry() {
    await writeFile(DIR + "/logs/geo_debug.log", "clicked\n");
    const n = selectedNode();
    if (!n) return;
    delete state.geoFailed[n.id];
    delete state.geoFailedAt[n.id];
    delete state.geoResolving[n.id];
    delete state.geo[n.id];
    const url = "http://ip-api.com/json/" + n.server + "?fields=status,country,countryCode,isp,org,as,query";
    const cmd = "/system/bin/curl -sS -m 6 " + shq(url) + " 2>&1";
    const raw = await sh(cmd);
    await writeFile(DIR + "/logs/geo_debug.log", cmd + "\n---\n" + raw + "\n");
    try {
      const j = JSON.parse(raw);
      if (j.status === "success") {
        state.geo[n.id] = { ip: j.query, country: j.country, cc: j.countryCode, isp: j.isp, org: j.org, as: j.as };
      }
    } catch (_) {}
    if (!state.geo[n.id]) { state.geoFailed[n.id] = true; state.geoFailedAt[n.id] = Date.now(); }
    render();
  }

  async function setMode(mode, btn) {
    if (!["rule","global","direct"].includes(mode)) return;
    await withBusy(btn, async () => {
      state.mode = mode;
      await saveState();
      const ok = await applyConfig();
      if (!ok) return;
      if (state.running) await restartCoreBg();
      toast("已切换到" + ({rule:"规则",global:"全局",direct:"直连"}[mode]) + "模式");
      await refresh();
    });
  }

  async function toggleService(btn) {
    if (state.running) {
      await withBusy(btn, async () => {
        await sh("sh " + DIR + "/ctl.sh stop");
        state.running = false;
        state.status = "stopped";
        render();
        toast("已停止内核");
      });
      return;
    }
    await withBusy(btn, async () => {
      const ok = await applyConfig(); if (!ok) return;
      const started = await startCoreBg();
      if (!started) { toast("启动失败，请检查日志"); return; }
      toast("已启动"); await refresh();
    });
  }

  async function updateCore(btn) {
    await withBusy(btn, async () => {
      const script = DIR + "/update_xray.sh";
      if (await sh("test -f " + shq(script) + " && echo 1") !== "1") { toast("更新脚本不存在"); return; }
      await sh(": > " + shq(DIR + "/logs/update.log"));
      await sh("nohup sh " + shq(script) + " >/dev/null 2>&1 & echo started");
      toast("正在检查 Xray 更新…");
      for (let i = 0; i < 150; i++) {
        await sleep(1000);
        const log = await sh("tail -n 8 " + shq(DIR + "/logs/update.log") + " 2>/dev/null");
        if (log.indexOf("updated to") >= 0) { toast("Xray 已更新，正在重载"); await refresh(); return; }
        if (log.indexOf("already latest") >= 0) { toast("Xray 已是最新"); return; }
        if (log.indexOf("failed:") >= 0) { toast("Xray 更新失败，查看日志"); return; }
      }
      toast("更新仍在后台进行，稍后查看日志");
    });
  }

  async function updateGeo(btn) {
    await withBusy(btn, async () => {
      const script = DIR + "/update_geo.sh";
      if (await sh("test -f " + shq(script) + " && echo 1") !== "1") { toast("Geo 更新脚本不存在"); return; }
      await sh(": > " + shq(DIR + "/logs/update_geo.log"));
      await sh("nohup sh " + shq(script) + " >/dev/null 2>&1 & echo started");
      toast("正在更新 Geo 数据库…");
      for (let i = 0; i < 180; i++) {
        await sleep(1000);
        const log = await sh("tail -n 10 " + shq(DIR + "/logs/update_geo.log") + " 2>/dev/null");
        if (log.indexOf("geo updated") >= 0) { toast("Geo 数据库已更新"); await refresh(); return; }
        if (log.indexOf("failed:") >= 0) { toast("Geo 更新失败，查看日志"); return; }
      }
      toast("Geo 更新仍在后台进行");
    });
  }

  async function saveApps(btn) {
    await withBusy(btn, async () => {
      const uids = [...state.appSel].filter((n) => n > 0).sort((a, b) => a - b);
      await writeFile(DIR + "/conf/apps.conf", state.appMode + "\n" + uids.join("\n") + (uids.length ? "\n" : ""));
      await writeFile(DIR + "/conf/ipv6_bypass", state.ipv6Bypass ? "1" : "0");
      await saveState();
      if (state.running) await restartCoreBg();
      toast("已保存 " + uids.length + " 个应用");
      await refresh();
    });
  }

  function logHint(text) {
    if (!text) return "";
    if (/i\/o timeout|context deadline exceeded|timeout/i.test(text)) return "检测到超时：检查节点连通性、DNS 或当前网络";
    if (/connection refused|connect: connection refused/i.test(text)) return "连接被拒绝：检查服务器端口或节点是否可用";
    if (/authentication failed|REALITY authentication failed/i.test(text)) return "认证失败：检查 UUID、Reality 公钥/ShortId 或协议参数";
    if (/no route to host|network is unreachable/i.test(text)) return "路由不可达：检查 TUN、ip rule 或默认网络";
    if (/failed: (download|api|parse|unzip|binary)/i.test(text)) return "更新失败：查看对应更新日志";
    return "";
  }

  async function loadLog(name) {
    if (!name) name = state.logName || "xray";
    state.logName = name;
    const pre = $("logView");
    const hint = $("logHint");
    if (pre) pre.textContent = "正在读取日志…";
    const txt = await shLines("tail -n 200 " + shq(DIR + "/logs/" + name + ".log") + " 2>/dev/null");
    const el = $("logView");
    if (el) el.textContent = txt || "（空）";
    if (hint) hint.textContent = txt ? logHint(txt) : "";
  }

  function openLogs() {
    const files = [["xray","Xray 内核"],["tunnel","TUN 隧道"],["route","路由规则"],["update","内核更新"],["update_geo","Geo 更新"]];
    openSheet(`<div class="sheet-title">运行日志</div><div class="sheet-sub">最近 200 行 · Xray 原始日志为英文</div>
      <div class="chips">${files.map(([id,label]) => `<button class="chip ${state.logName === id ? "on" : ""}" onclick="window.__logSelect('${id}')">${label}</button>`).join("")}</div>
      <div class="muted" id="logHint" style="margin-top:6px"></div>
      <pre id="logView" class="log-pre">正在读取日志…</pre>
      <div class="row" style="margin-top:10px"><button class="btn ghost" style="flex:1" onclick="window.__logRefresh()">刷新</button><button class="btn ghost" style="flex:1" onclick="window.__logCopy()">复制</button><button class="btn danger" style="flex:1" onclick="window.__logClear()">清空</button></div>
      <div class="muted" style="margin-top:8px">提示：日志可能包含域名、IP 和订阅请求信息，复制前请确认。</div>`);
    loadLog(state.logName);
    if (state.logTimer) clearInterval(state.logTimer);
    state.logTimer = setInterval(() => { if ($("logView") && !$("sheet").hidden) loadLog(state.logName); }, 3000);
  }

  async function clearLog() {
    await sh(": > " + shq(DIR + "/logs/" + state.logName + ".log"));
    await loadLog(state.logName);
    toast("已清空日志");
  }

  function copyLog() {
    const el = $("logView");
    if (!el) return;
    const text = el.textContent || "";
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (_) {}
    document.body.removeChild(ta);
    toast(ok ? "日志已复制" : "复制失败，请长按选择复制");
  }

  function bind() {
    document.querySelectorAll(".nav-item").forEach((b) => b.addEventListener("click", () => {
      state.tab = b.dataset.tab; render();
      if (state.tab === "rules" && !state.apps) loadApps();
    }));
    $("settingsBtn").addEventListener("click", async () => {
      try { await refresh(); } catch (_) {}
      openSheet(`<div class="sheet-title">设置</div><div class="sheet-sub">LinkeTun 2.1 · Xray</div><div class="sheet-row"><div class="l">内核</div><div class="v mono">${esc(state.version || "—")}</div></div><div class="sheet-row"><div class="l">接口</div><div class="v mono">${esc(state.iface || "—")}${state.ifaceUp ? " · UP" : state.iface ? " · 不可用" : ""}</div></div><div class="sheet-row"><div><div class="l">运行日志</div><div class="d">排查错误</div></div><button class="btn ghost small" onclick="window.__openLogs()">查看</button></div>
      <div class="sheet-row"><div><div class="l">内核更新</div><div class="d">Xray 在线更新</div></div><button class="btn ghost small" onclick="window.__updateCore(this)">更新</button></div>
      <div class="sheet-row"><div><div class="l">重启内核</div><div class="d">Xray + TUN</div></div><button class="btn ghost small" onclick="window.__restart(this)">重启</button></div>
      <div class="sheet-row"><div class="l">主题</div><button class="btn ghost small" onclick="window.__theme()">切换</button></div><div class="muted" style="margin-top:12px">Xray + hev-socks5-tunnel</div>`);
    });
    $("sheetBackdrop").addEventListener("click", closeSheet);
    window.__closeSheet = closeSheet;
    window.__toggle = toggleService; window.__restart = restartCore; window.__speedTest = speedTest;
    window.__setMode = setMode; window.__updateCore = updateCore; window.__geoRetry = geoRetry; window.__refreshLatency = refreshLatency; window.__refreshGeo = refreshGeo;
    window.__select = selectNode; window.__group = (v) => { state.nodeGroup = v === "all" ? "all" : decodeURIComponent(v); render(); };
    window.__sort = (v) => { state.nodeSort = v; render(); };
    window.__openAdd = openAdd; window.__addSub = addSub; window.__updateSub = updateSub; window.__updateAll = updateAll;
    window.__toggleSub = toggleSub; window.__deleteSub = deleteSub; window.__confirmDelete = confirmDelete;
    window.__renameSub = openRename; window.__doRename = doRename;
    window.__appType = (v) => { state.appType = v; render(); };
    window.__appToggle = (uid) => { if (state.appSel.has(uid)) state.appSel.delete(uid); else state.appSel.add(uid); render(); };
    window.__allApps = async (el) => { await withBusy(el, async () => { appRows().forEach((a) => state.appSel.add(a.uid)); render(); }); };
    window.__clearApps = async (el) => { await withBusy(el, async () => { state.appSel.clear(); render(); }); };
    window.__toggleAppMode = () => { state.appMode = state.appMode === "whitelist" ? "blacklist" : "whitelist"; render(); };
    window.__toggleIpv6 = () => { state.ipv6Bypass = !state.ipv6Bypass; render(); };
    window.__saveApps = saveApps;
    window.__updateGeo = updateGeo;
    window.__openLogs = openLogs; window.__logSelect = (n) => { state.logName = n; openLogs(); }; window.__logRefresh = () => loadLog(state.logName); window.__logClear = clearLog; window.__logCopy = copyLog;
    window.__theme = () => { const l = document.documentElement.dataset.theme === "light"; document.documentElement.dataset.theme = l ? "dark" : "light"; localStorage.setItem("tc2-theme", l ? "dark" : "light"); };
  }
  document.addEventListener("DOMContentLoaded", () => {
    document.documentElement.dataset.theme = localStorage.getItem("tc2-theme") || "light";
    bind(); render(); refresh();
    setInterval(() => { if (state.tab === "home") pollTraffic(); }, 2000);
    setInterval(async () => {
      if (state.refreshing || state.testing) return;
      try {
        const st = (await coreStatus()).trim();
        if (st && st !== state.status) {
          state.status = st;
          state.running = st === "running";
          renderStatus();
          if (state.tab === "home") render();
        }
      } catch (_) {}
    }, 2500);
  });
})();
