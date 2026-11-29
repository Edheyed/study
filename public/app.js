/* CFA L1 自學 MVP：純前端，進度存喺瀏覽器 localStorage */
"use strict";

const KEY = "cfa-mvp-v1";
const $app = document.getElementById("app");
let MODULES = null;          // modules.json
const LM_CACHE = new Map();  // id → 課程資料
let SEARCH = null;           // search.json（第一次搜尋先載入）

// ---------- 進度 ----------
function loadState() {
  try { return Object.assign({ done: {}, opened: {}, last: null, quiz: {}, cards: {} }, JSON.parse(localStorage.getItem(KEY) || "{}")); }
  catch { return { done: {}, opened: {}, last: null, quiz: {}, cards: {} }; }
}
let S = loadState();
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* 私密模式：只喺今次有效 */ } }

// ---------- 資料 ----------
async function getModules() {
  if (!MODULES) MODULES = await (await fetch("data/modules.json")).json();
  return MODULES;
}
async function getLM(id) {
  if (!LM_CACHE.has(id)) {
    let r;
    try { r = await fetch(lmURL(id)); } catch { r = null; }
    if (!r || !r.ok) {
      throw new Error(navigator.onLine === false || (r && r.status === 503)
        ? "呢課未下載。連線之後再開，或者喺首頁撳「下載全部課程」。"
        : "找不到這一課");
    }
    LM_CACHE.set(id, await r.json());
  }
  return LM_CACHE.get(id);
}
const lmURL = id => `data/lm/${encodeURIComponent(id)}.json`;

// ---------- 離線 ----------
const DATA_CACHE = "cfa-data";
const canCache = "caches" in window;
let downloading = false;

async function offlineCount() {
  if (!canCache) return 0;
  try {
    const keys = await (await caches.open(DATA_CACHE)).keys();
    return keys.filter(k => k.url.includes("/data/lm/")).length;
  } catch { return 0; }
}

async function downloadAll(onProgress) {
  const urls = [
    "data/modules.json", "data/search.json",
    ...allLMs().map(l => lmURL(l.id)),
  ];
  const cache = await caches.open(DATA_CACHE);
  let done = 0, failed = 0;
  const queue = [...urls];
  async function worker() {
    while (queue.length) {
      const u = queue.shift();
      try {
        const res = await fetch(u, { cache: "no-cache" });
        if (!res.ok) throw new Error(res.status);
        await cache.put(u, res);
      } catch { failed++; }
      onProgress(++done, urls.length);
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  return failed;
}

async function renderOfflineCard() {
  const box = document.getElementById("offline");
  if (!box) return;
  if (!canCache) { box.innerHTML = `<span class="muted">呢個瀏覽器唔支援離線使用。</span>`; return; }
  const total = allLMs().length;
  const n = await offlineCount();
  const all = n >= total;
  box.innerHTML = `
    <div class="row" style="align-items:center">
      <div class="grow">
        <b>${all ? "✓ 全部課程已可離線使用" : "離線使用"}</b>
        <div class="muted" style="font-size:13px">已下載 ${n}/${total} 課${all ? "" : " · 全部約 14 MB"}</div>
      </div>
      <button class="btn ${all ? "" : "pri"}" id="dl">${all ? "更新" : "下載全部課程"}</button>
    </div>
    <div id="dlp"></div>`;
  document.getElementById("dl").onclick = async () => {
    if (downloading) return;
    if (navigator.onLine === false) { alert("而家冇網絡，連線之後再下載。"); return; }
    downloading = true;
    const btn = document.getElementById("dl"), p = document.getElementById("dlp");
    btn.disabled = true;
    const failed = await downloadAll((d, t) => {
      btn.textContent = `下載中 ${d}/${t}`;
      p.innerHTML = `<div style="margin-top:10px">${bar(pct(d, t))}</div>`;
    });
    downloading = false;
    if (failed) alert(`有 ${failed} 個檔案下載失敗，請稍後撳「更新」再試。`);
    renderOfflineCard();
  };
}

function updateNet() {
  document.body.classList.toggle("is-offline", navigator.onLine === false);
}
window.addEventListener("online", updateNet);
window.addEventListener("offline", updateNet);
updateNet();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => { /* 唔支援就照常用網上版 */ });
  });
}
function allLMs() { return MODULES.flatMap(v => v.lms.map(l => ({ ...l, vol_zh: v.vol_zh }))); }
function findLM(id) { return allLMs().find(l => l.id === id); }
function volNum(vol) { return vol.match(/^V(\d+)/)[1]; }

// ---------- 小工具 ----------
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function status(id) { return S.done[id] ? "done" : S.opened[id] ? "go" : ""; }
function chip(id) {
  const s = status(id);
  return `<span class="chip ${s}">${s === "done" ? "✓ 完成" : s === "go" ? "讀緊" : "未開始"}</span>`;
}
function pct(a, b) { return b ? Math.round(a * 100 / b) : 0; }
function bar(p) { return `<div class="bar"><i style="width:${p}%"></i></div>`; }
function setTab(t) { document.querySelectorAll("#tabs a").forEach(a => a.classList.toggle("on", a.dataset.tab === t)); }
function missCount() {
  return Object.values(S.quiz).filter(v => v === "miss").length + Object.values(S.cards).filter(v => v === "miss").length;
}

// ---------- 頁面：首頁 ----------
async function viewHome() {
  setTab("home");
  const mods = await getModules();
  const lms = allLMs();
  const done = lms.filter(l => S.done[l.id]);
  const hoursAll = lms.reduce((a, l) => a + (l.hours || 0), 0);
  const hoursDone = done.reduce((a, l) => a + (l.hours || 0), 0);
  const last = S.last && findLM(S.last.id);
  const next = last && !S.done[last.id] ? last : lms.find(l => !S.done[l.id]);
  const miss = missCount();
  $app.innerHTML = `
    <section class="card hero">
      <div class="stats">
        <div class="stat"><b>${done.length}<small class="muted">/${lms.length}</small></b><span>完成課數</span></div>
        <div class="stat"><b>${Math.round(hoursDone)}<small class="muted">/${Math.round(hoursAll)}</small></b><span>估算時數</span></div>
        <div class="stat"><b>${miss}</b><span>待複習</span></div>
      </div>
      ${bar(pct(done.length, lms.length))}
      <div class="row">
        ${next ? `<a class="btn pri grow" href="#/lm/${next.id}${last && last.id === next.id && last.sec ? "/" + last.sec : ""}">${last && last.id === next.id ? "繼續" : "開始"}：V${esc(volNum(next.vol))}-LM${String(next.num).padStart(2, "0")} ${esc(next.title)}</a>` : `<span class="muted">全部課程已完成 🎉</span>`}
        ${miss ? `<a class="btn" href="#/review">🔁 複習 ${miss} 題</a>` : ""}
      </div>
    </section>
    <h2 class="t">十卷課程</h2>
    <div class="vols">${mods.map(v => {
      const d = v.lms.filter(l => S.done[l.id]).length;
      const h = v.lms.reduce((a, l) => a + (l.hours || 0), 0);
      return `<a class="card vol" href="#/vol/${v.vol}">
        <div class="n">V${volNum(v.vol)}</div><div class="nm">${esc(v.vol_zh)}</div>
        ${bar(pct(d, v.lms.length))}
        <div class="meta">${d}/${v.lms.length} 課 · 約 ${Math.round(h)} 小時</div></a>`;
    }).join("")}</div>
    <section class="card" id="offline" style="margin-top:16px"></section>
    <p class="notice">進度只儲存喺呢部裝置嘅瀏覽器。清除瀏覽器資料會清走進度。</p>`;
  renderOfflineCard();
}

// ---------- 頁面：卷 ----------
async function viewVol(vol) {
  setTab("home");
  const v = (await getModules()).find(x => x.vol === vol);
  if (!v) return notFound();
  $app.innerHTML = `
    <div class="crumb"><a href="#/">課程</a> › V${volNum(vol)}</div>
    <h1>${esc(v.vol_zh)}</h1>
    <div class="list">${v.lms.map(l => `
      <a class="card lmrow" href="#/lm/${l.id}">
        <span class="num">LM${String(l.num).padStart(2, "0")}</span>
        <span class="grow"><div class="ti">${esc(l.title)}</div><div class="en">${esc(l.title_en || "")}${l.hours ? ` · ${l.hours} 小時` : ""}${l.n_quiz ? ` · ${l.n_quiz} 題` : ""}</div></span>
        ${chip(l.id)}
      </a>`).join("")}</div>`;
}

// ---------- 頁面：課 ----------
const KIND = { formulas: "公式", traps: "易錯", selfcheck: "自測", answers: "答案", practice: "原文題", coverage: "覆蓋" };
async function viewLM(id, sec) {
  setTab("home");
  await getModules();
  const meta = findLM(id);
  if (!meta) return notFound();
  $app.innerHTML = `<p class="muted pad">載入 ${esc(meta.title)}…</p>`;
  const d = await getLM(id);
  if (!S.opened[id]) { S.opened[id] = Date.now(); }
  S.last = { id, sec: sec || null }; save();
  const lms = allLMs(), i = lms.findIndex(l => l.id === id);
  const prev = lms[i - 1], next = lms[i + 1];
  $app.innerHTML = `
    <div class="crumb"><a href="#/">課程</a> › <a href="#/vol/${d.vol}">V${volNum(d.vol)} ${esc(meta.vol_zh)}</a> › LM${String(d.num).padStart(2, "0")}</div>
    <h1>${esc(d.title)}</h1>
    <div class="muted" style="font-size:14px">${esc(d.title_en || "")}${d.hours ? ` · 約 ${d.hours} 小時` : ""}</div>
    <div class="actions"><div class="card row">
      <a class="btn grow" href="#/quiz/${id}" ${d.quiz.length ? "" : 'aria-disabled="true" style="pointer-events:none;opacity:.45"'}>📝 自測 ${d.quiz.length}</a>
      <a class="btn grow" href="#/cards/${id}" ${d.cards.length ? "" : 'aria-disabled="true" style="pointer-events:none;opacity:.45"'}>⚠️ 易錯 ${d.cards.length}</a>
      <button class="btn ${S.done[id] ? "ok" : "pri"} grow" id="done">${S.done[id] ? "✓ 完成" : "標記完成"}</button>
    </div></div>
    <details class="card toc"><summary>本課目錄（${d.toc.length} 段）</summary><ol>
      ${d.toc.map(t => `<li><a href="#/lm/${id}/${t.id}">${esc(t.title)}</a>${KIND[t.kind] ? `<span class="chip k">${KIND[t.kind]}</span>` : ""}</li>`).join("")}
    </ol></details>
    <article class="note">${d.html}</article>
    <div class="pager">
      ${prev ? `<a class="btn" href="#/lm/${prev.id}">‹ ${esc(prev.title)}</a>` : "<span></span>"}
      ${next ? `<a class="btn" href="#/lm/${next.id}">${esc(next.title)} ›</a>` : "<span></span>"}
    </div>`;
  document.getElementById("done").onclick = () => {
    if (S.done[id]) delete S.done[id]; else S.done[id] = Date.now();
    save(); viewLM(id, S.last && S.last.sec);
  };
  if (sec) {
    const el = document.getElementById(sec);
    if (el) requestAnimationFrame(() => el.scrollIntoView({ block: "start" }));
  } else window.scrollTo(0, 0);
  // 記住讀到邊一段
  const io = new IntersectionObserver(es => {
    for (const e of es) if (e.isIntersecting) { S.last = { id, sec: e.target.id }; save(); }
  }, { rootMargin: "-20% 0px -70% 0px" });
  document.querySelectorAll(".note .sec").forEach(s => io.observe(s));
  cleanup = () => io.disconnect();
}

// ---------- 頁面：自我檢查／易錯位卡（同一套流程） ----------
// mode: "quiz" | "cards" | "review"
async function viewDrill(mode, id) {
  setTab(mode === "review" ? "review" : "home");
  await getModules();
  let items = [], title, back;
  if (mode === "review") {
    const ids = new Set([...Object.keys(S.quiz).filter(k => S.quiz[k] === "miss"), ...Object.keys(S.cards).filter(k => S.cards[k] === "miss")]
      .map(k => k.split("#")[0]));
    $app.innerHTML = `<p class="muted pad">載入錯題…</p>`;
    for (const lid of ids) {
      const d = await getLM(lid);
      d.quiz.forEach(q => { if (S.quiz[q.id] === "miss") items.push({ ...q, type: "quiz", lm: lid, lmTitle: d.title }); });
      d.cards.forEach(c => { if (S.cards[c.id] === "miss") items.push({ ...c, type: "cards", lm: lid, lmTitle: d.title }); });
    }
    title = "重做錯題"; back = "#/review";
  } else {
    const d = await getLM(id);
    const src = mode === "quiz" ? d.quiz : d.cards;
    items = src.map(x => ({ ...x, type: mode, lm: id, lmTitle: d.title }));
    title = `${mode === "quiz" ? "自我檢查" : "易錯位卡"}：${d.title}`; back = `#/lm/${id}`;
  }
  if (!items.length) {
    $app.innerHTML = `<div class="empty"><div class="big">🎉</div><p>${mode === "review" ? "冇錯題，做得好！" : "呢課冇題目。"}</p><a class="btn" href="${back}">返回</a></div>`;
    return;
  }
  let k = 0, shown = false, ok = 0, miss = 0;
  const store = t => (t === "quiz" ? S.quiz : S.cards);
  function render() {
    if (k >= items.length) {
      $app.innerHTML = `<div class="card empty"><div class="big">${miss ? "💪" : "🎉"}</div>
        <h1>完成 ${items.length} 題</h1><p>答到 ${ok} · 未答到 ${miss}</p>
        <div class="row" style="justify-content:center">
          ${miss ? `<a class="btn pri" href="#/review">去錯題本</a>` : ""}<a class="btn" href="${back}">返回</a></div></div>`;
      return;
    }
    const it = items[k];
    const isQuiz = it.type === "quiz";
    const ansHTML = isQuiz
      ? (it.a ? it.a : `<p class="muted">筆記冇附標準答案。答唔到嘅話，返去相關段落溫習：</p>`)
      : `<p class="muted">呢條係考試常見陷阱。你之前記唔記得？</p>`;
    $app.innerHTML = `
      <div class="crumb"><a href="${back}">‹ 返回</a></div>
      <div class="prog"><span class="muted" style="font-size:13px">${k + 1} / ${items.length}</span>${bar(pct(k, items.length))}</div>
      <section class="card qcard">
        <div class="qtag"><span>${isQuiz ? "📝 自我檢查" : "⚠️ 易錯位"}</span><span>${esc(it.lmTitle)}</span></div>
        <div class="qbody">${isQuiz ? it.q : (shown ? it.html : `<p class="muted">先諗吓：呢課有咩易錯位？撳「睇卡」對答案。</p>`)}</div>
        ${shown ? `<div class="ans">${isQuiz ? ansHTML : ansHTML}<p><a href="#/lm/${it.lm}/${it.asec && it.a ? it.asec : it.sec}">↗ 打開筆記相關段落</a></p></div>` : ""}
      </section>
      <div class="row" style="margin-top:12px">
        ${shown
          ? `<button class="btn no grow" data-r="miss">✗ ${isQuiz ? "未答到" : "未記住"}</button><button class="btn ok grow" data-r="ok">✓ ${isQuiz ? "答到" : "記住咗"}</button>`
          : `<button class="btn pri grow" data-r="show">${isQuiz ? "顯示答案" : "睇卡"}</button><button class="btn" data-r="skip">跳過</button>`}
      </div>`;
    $app.querySelectorAll("[data-r]").forEach(b => b.onclick = () => {
      const r = b.dataset.r;
      if (r === "show") { shown = true; return render(); }
      if (r === "ok" || r === "miss") {
        store(it.type)[it.id] = r; save();
        r === "ok" ? ok++ : miss++;
      }
      k++; shown = false; render(); window.scrollTo(0, 0);
    });
  }
  render();
}

// ---------- 頁面：錯題本 ----------
async function viewReview() {
  setTab("review");
  await getModules();
  const byLM = {};
  for (const [qid, v] of Object.entries(S.quiz)) if (v === "miss") (byLM[qid.split("#")[0]] ||= { q: 0, c: 0 }).q++;
  for (const [cid, v] of Object.entries(S.cards)) if (v === "miss") (byLM[cid.split("#")[0]] ||= { q: 0, c: 0 }).c++;
  const ids = Object.keys(byLM);
  const total = missCount();
  const doneQ = Object.keys(S.quiz).length + Object.keys(S.cards).length;
  $app.innerHTML = `
    <h1>錯題本</h1>
    <p class="muted">做過 ${doneQ} 題 · 待複習 ${total} 題。答到嘅題會自動移出錯題本。</p>
    ${total ? `<a class="btn pri" href="#/drill/review" style="width:100%">🔁 重做全部 ${total} 題</a>` : `<div class="empty"><div class="big">📭</div><p>未有錯題。去任何一課撳「自我檢查」開始。</p></div>`}
    <div class="list" style="margin-top:12px">${ids.map(id => {
      const l = findLM(id); if (!l) return "";
      return `<a class="card lmrow" href="#/lm/${id}"><span class="num">V${volNum(l.vol)}-${String(l.num).padStart(2, "0")}</span>
        <span class="grow"><div class="ti">${esc(l.title)}</div><div class="en">${byLM[id].q ? `${byLM[id].q} 條自測` : ""}${byLM[id].q && byLM[id].c ? " · " : ""}${byLM[id].c ? `${byLM[id].c} 張易錯卡` : ""}</div></span></a>`;
    }).join("")}</div>
    ${doneQ ? `<p class="notice"><button class="btn" id="reset">清除全部作答紀錄</button></p>` : ""}`;
  const r = document.getElementById("reset");
  if (r) r.onclick = () => { if (confirm("清除全部自測同易錯卡紀錄？課程完成狀態會保留。")) { S.quiz = {}; S.cards = {}; save(); viewReview(); } };
}

// ---------- 頁面：搜尋 ----------
let lastQ = "";
async function viewSearch() {
  setTab("search");
  await getModules();
  $app.innerHTML = `<h1>搜尋筆記</h1>
    <input id="q" type="search" placeholder="例如：久期、FCFF、LIFO" value="${esc(lastQ)}" autocomplete="off">
    <p class="muted" id="st" style="font-size:13px"></p><div class="list" id="res"></div>`;
  const q = document.getElementById("q"), st = document.getElementById("st"), res = document.getElementById("res");
  if (!SEARCH) {
    st.textContent = "載入搜尋索引…";
    let r;
    try { r = await fetch("data/search.json"); } catch { r = null; }
    if (!r || !r.ok) throw new Error("搜尋索引未下載。連線之後再試，或者喺首頁撳「下載全部課程」。");
    SEARCH = (await r.json()).map(x => ({ ...x, low: x.text.toLowerCase() }));
    st.textContent = "";
  }
  let t;
  const run = () => {
    lastQ = q.value.trim();
    const terms = lastQ.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) { res.innerHTML = ""; st.textContent = ""; return; }
    const hits = [];
    for (const r of SEARCH) {
      if (terms.every(w => r.low.includes(w) || r.title.toLowerCase().includes(w))) {
        const score = terms.reduce((a, w) => a + (r.title.toLowerCase().includes(w) ? 10 : 0) + r.low.split(w).length - 1, 0);
        hits.push({ r, score });
      }
    }
    hits.sort((a, b) => b.score - a.score);
    st.textContent = `${hits.length} 個段落${hits.length > 50 ? "，顯示頭 50 個" : ""}`;
    const re = new RegExp(terms.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "gi");
    res.innerHTML = hits.slice(0, 50).map(({ r }) => {
      const l = findLM(r.lm);
      const i = Math.max(0, r.low.indexOf(terms[0]) - 40);
      const snip = (i ? "…" : "") + r.text.slice(i, i + 140) + "…";
      return `<a class="card hit" href="#/lm/${r.lm}/${r.sec}">
        <div class="w">V${volNum(l.vol)}-LM${String(l.num).padStart(2, "0")} ${esc(l.title)} › ${esc(r.title)}</div>
        <div class="s">${esc(snip).replace(re, m => `<mark>${m}</mark>`)}</div></a>`;
    }).join("");
  };
  q.oninput = () => { clearTimeout(t); t = setTimeout(run, 150); };
  run(); q.focus();
}

function notFound() { $app.innerHTML = `<div class="empty"><div class="big">🤔</div><p>搵唔到呢頁。</p><a class="btn" href="#/">返首頁</a></div>`; }

// ---------- 路由 ----------
let cleanup = null;
async function route() {
  if (cleanup) { cleanup(); cleanup = null; }
  const p = location.hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
  try {
    if (!p[0]) await viewHome();
    else if (p[0] === "vol") await viewVol(p[1]);
    else if (p[0] === "lm") await viewLM(p[1], p[2]);
    else if (p[0] === "quiz") await viewDrill("quiz", p[1]);
    else if (p[0] === "cards") await viewDrill("cards", p[1]);
    else if (p[0] === "drill" && p[1] === "review") await viewDrill("review");
    else if (p[0] === "review") await viewReview();
    else if (p[0] === "search") await viewSearch();
    else notFound();
  } catch (e) {
    $app.innerHTML = `<div class="empty"><div class="big">⚠️</div><p>載入失敗：${esc(e.message)}</p><a class="btn" href="#/">返首頁</a></div>`;
  }
  if (p[0] !== "lm" || !p[2]) window.scrollTo(0, 0);
}
window.addEventListener("hashchange", route);

// ---------- 深淺色 ----------
const themeBtn = document.getElementById("theme");
function applyTheme(t) { if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme; }
try { applyTheme(localStorage.getItem(KEY + "-theme")); } catch { }
themeBtn.onclick = () => {
  const dark = document.documentElement.dataset.theme
    ? document.documentElement.dataset.theme === "dark"
    : matchMedia("(prefers-color-scheme: dark)").matches;
  const t = dark ? "light" : "dark";
  applyTheme(t);
  try { localStorage.setItem(KEY + "-theme", t); } catch { }
};

route();
