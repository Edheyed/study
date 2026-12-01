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

// ---------- 連續學習日數 ----------
const MILESTONES = [3, 7, 14, 30, 60, 100];
function markActive() {
  S.days ||= {};
  const first = !S.days[today()];
  S.days[today()] = 1;
  if (first) {
    const n = streak();
    S.msShown ||= {};
    if (MILESTONES.includes(n) && !S.msShown[n]) { S.msShown[n] = 1; setTimeout(() => milestone(n), 500); }
  }
}

// ---------- Chiikawa 素材（只喺 private-theme branch；搵唔到圖就自動隱藏） ----------
const ck = (name, cls = "") => `<img src="chiikawa/${name}.png" class="${cls}" alt="" onerror="this.closest('.ck-wrap')?.remove();this.remove()">`;
function ckStage(size = "") { return `<div class="ck-wrap ck-stage ${size}">${ck("group", "ck-bounce")}</div>`; }
function runBar(p) {
  return `<div class="bar run"><i style="width:${p}%"></i>${ck("runner", "runner")}</div>`
    .replace('class="runner"', `class="runner" style="left:${p}%"`);
}
function overlay(html, ms = 0) {
  const el = document.createElement("div");
  el.className = "mascot ck-overlay";
  el.setAttribute("role", "status");
  el.innerHTML = html;
  document.body.appendChild(el);
  let gone = false;
  const close = () => { if (gone) return; gone = true; el.classList.add("out"); setTimeout(() => el.remove(), 400); };
  el.addEventListener("click", close);
  if (ms) setTimeout(close, ms);
}
function milestone(n) {
  overlay(`<div class="ck-card">
    <div class="ck-wrap ck-logo">${ck("logo")}</div>
    ${ckStage()}
    <h2>連續學習 ${n} 日！</h2>
    <p class="muted">${n >= 30 ? "堅持得好好，考試一定得 ♡" : "好叻呀，繼續保持 ♡"}</p>
    <span class="btn pri">繼續</span></div>`);
}
function streak() {
  const d = S.days || {}; let t = today(), n = 0;
  if (!d[t]) t--;
  while (d[t]) { n++; t--; }
  return n;
}

const ICON = {
  cards: '<svg class="i" viewBox="0 0 24 24"><rect x="3" y="6" width="14" height="15" rx="3"/><path d="M7 3h11a3 3 0 0 1 3 3v11"/></svg>',
  redo: '<svg class="i" viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
  pen: '<svg class="i" viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
  search: '<svg class="i" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  chev: '<svg class="i chev" viewBox="0 0 24 24" style="width:18px;height:18px"><path d="m9 6 6 6-6 6"/></svg>',
  x: '<svg class="i" viewBox="0 0 24 24" style="width:18px;height:18px"><path d="M18 6 6 18M6 6l12 12"/></svg>',
};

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
  srsInit();
  const c = srsCounts(S.srsCfg), due = c.due + c.newToday;
  const st = streak(), t = today();
  const wk = ["日", "一", "二", "三", "四", "五", "六"];
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = t - 6 + i, dow = new Date(d * DAY).getUTCDay();
    return `<span class="${d === t ? "today" : ""}"><i class="${(S.days || {})[d] ? "on" : ""}">${(S.days || {})[d] ? "♥" : ""}</i>${d === t ? "今" : wk[dow]}</span>`;
  }).join("");
  const resume = last && next && last.id === next.id;
  const greet = st ? `連續學咗 ${st} 日，好叻！` : "今日都要加油 ♡";
  $app.innerHTML = `
    <div class="hello">
      <div><div class="muted small">${greet}</div><h1>今日學乜好？</h1></div>
      <div class="streak" title="連續學習日數"><span class="heart">♥</span>${st}<small>日</small></div>
    </div>
    ${next ? `
    <a class="card continue" href="#/lm/${next.id}${resume && last.sec ? "/" + last.sec : ""}">
      <div class="eyebrow">${resume ? "繼續讀" : "下一課"} · V${volNum(next.vol)}-LM${String(next.num).padStart(2, "0")} · ${esc(next.vol_zh)}</div>
      <div class="ctitle">${esc(next.title)}</div>
      <div class="cmeta">${next.hours ? `約 ${next.hours} 小時` : ""}${next.n_quiz ? ` · ${next.n_quiz} 條自測` : ""}</div>
      <span class="btn pri">${resume ? "繼續學習" : "開始學習"}</span>
    </a>` : `<div class="card empty"><div class="big">♡</div><p>全部課程讀完！考試加油！</p></div>`}
    <div class="tools">
      <a class="tool t-blue" href="#/srs"><span class="ic">${ICON.cards}</span><b>溫卡</b><small>${due ? `到期 ${c.due} · 新卡 ${c.newToday}` : c.learned ? "今日溫完 ♡" : "讀完一課就有卡"}</small>${due ? `<span class="badge">${due}</span>` : ""}</a>
      <a class="tool t-pink" href="#/review"><span class="ic">${ICON.redo}</span><b>錯題本</b><small>${miss ? `${miss} 題待複習` : "未有錯題"}</small>${miss ? `<span class="badge">${miss}</span>` : ""}</a>
      ${next ? `<a class="tool t-cream" href="#/quiz/${next.id}"><span class="ic">${ICON.pen}</span><b>自測</b><small>${esc(next.title)}</small></a>` : ""}
      <a class="tool t-slate" href="#/search"><span class="ic">${ICON.search}</span><b>搜尋筆記</b><small>久期、FCFF、LIFO…</small></a>
    </div>
    <div class="card" style="margin-top:12px">
      <div class="overall">
        <div class="grow"><b>總進度 ${done.length}/${lms.length} 課</b><span class="muted small"> · ${Math.round(hoursDone)}/${Math.round(hoursAll)} 小時</span>${bar(pct(done.length, lms.length))}</div>
      </div>
      <div class="week">${week}</div>
    </div>
    <h2 class="t">十卷課程</h2>
    <div class="group">${mods.map(v => {
      const d = v.lms.filter(l => S.done[l.id]).length;
      const h = v.lms.reduce((a, l) => a + (l.hours || 0), 0);
      return `<a class="vrow" href="#/vol/${v.vol}">
        <span class="vbadge">V${volNum(v.vol)}</span>
        <span class="grow"><div class="nm">${esc(v.vol_zh)}</div><div class="meta">${d}/${v.lms.length} 課 · 約 ${Math.round(h)} 小時</div>${bar(pct(d, v.lms.length))}</span>
        ${ICON.chev}</a>`;
    }).join("")}</div>
    <h2 class="t">設定</h2>
    <section class="card" id="offline"></section>
    <p class="notice">進度只儲存喺呢部裝置，唔會上載。清除瀏覽器資料會清走。</p>`;
  renderOfflineCard();
}

// ---------- 頁面：卷 ----------
async function viewVol(vol) {
  setTab("home");
  const v = (await getModules()).find(x => x.vol === vol);
  if (!v) return notFound();
  $app.innerHTML = `
    <div class="crumb"><a href="#/">學習</a> › V${volNum(vol)}</div>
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
  S.last = { id, sec: sec || null }; markActive(); save();
  const lms = allLMs(), i = lms.findIndex(l => l.id === id);
  const prev = lms[i - 1], next = lms[i + 1];
  $app.innerHTML = `
    <div class="crumb"><a href="#/">學習</a> › <a href="#/vol/${d.vol}">V${volNum(d.vol)} ${esc(meta.vol_zh)}</a> › LM${String(d.num).padStart(2, "0")}</div>
    <h1>${esc(d.title)}</h1>
    <div class="muted" style="font-size:14px">${esc(d.title_en || "")}${d.hours ? ` · 約 ${d.hours} 小時` : ""}</div>
    <div class="actions">
      <a class="btn" href="#/quiz/${id}" ${d.quiz.length ? "" : 'aria-disabled="true" style="pointer-events:none;opacity:.45"'}>自測 ${d.quiz.length}</a>
      <a class="btn" href="#/cards/${id}" ${d.cards.length ? "" : 'aria-disabled="true" style="pointer-events:none;opacity:.45"'}>易錯 ${d.cards.length}</a>
      <button class="btn ${S.done[id] ? "ok" : "pri"}" id="done">${S.done[id] ? "✓ 已完成" : "標記完成 ♡"}</button>
    </div>
    <details class="card toc"><summary>本課目錄（${d.toc.length} 段）</summary><ol>
      ${d.toc.map(t => `<li><a href="#/lm/${id}/${t.id}">${esc(t.title)}</a>${KIND[t.kind] ? `<span class="chip k">${KIND[t.kind]}</span>` : ""}</li>`).join("")}
    </ol></details>
    <article class="note">${d.html}</article>
    <div class="pager">
      ${prev ? `<a class="btn" href="#/lm/${prev.id}">‹ ${esc(prev.title)}</a>` : "<span></span>"}
      ${next ? `<a class="btn" href="#/lm/${next.id}">${esc(next.title)} ›</a>` : "<span></span>"}
    </div>`;
  document.getElementById("done").onclick = () => {
    const justDone = !S.done[id];
    if (S.done[id]) delete S.done[id]; else S.done[id] = Date.now();
    save(); viewLM(id, S.last && S.last.sec);
    if (justDone) celebrate();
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
      document.body.classList.remove("focus");
      $app.innerHTML = `<div class="card empty donecard">${ckStage()}
        <h1>完成 ${items.length} 題 ♡</h1><p>答到 ${ok} · 未答到 ${miss}</p>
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
      <div class="topbar"><a class="x" href="${back}" aria-label="離開">${ICON.x}</a>${runBar(pct(k, items.length))}<span class="cnt">${k + 1} / ${items.length}</span></div>
      <section class="card qcard">
        <div class="qtag"><span class="chip">${isQuiz ? "自測" : "易錯位"}</span><span>${esc(it.lmTitle)}</span></div>
        <div class="qbody">${isQuiz ? it.q : (shown ? it.html : `<p class="muted">先諗吓：呢課有咩易錯位？撳「睇卡」對答案。</p>`)}</div>
        ${shown ? `<div class="ans">${ansHTML}<p><a href="#/lm/${it.lm}/${it.asec && it.a ? it.asec : it.sec}">↗ 打開筆記相關段落</a></p></div>` : ""}
      </section>
      <div class="dock"><div class="dock-in">
        ${shown
          ? `<button class="btn no grow" data-r="miss">${isQuiz ? "未答到" : "未記住"}</button><button class="btn ok grow" data-r="ok">${isQuiz ? "答到 ♡" : "記住咗 ♡"}</button>`
          : `<button class="btn" data-r="skip" style="flex:0 0 auto">跳過</button><button class="btn pri grow" data-r="show">${isQuiz ? "顯示答案" : "睇卡"}</button>`}
      </div></div>`;
    $app.querySelectorAll("[data-r]").forEach(b => b.onclick = () => {
      const r = b.dataset.r;
      if (r === "show") { shown = true; return render(); }
      if (r === "ok" || r === "miss") {
        store(it.type)[it.id] = r; markActive(); save();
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
    ${total ? `<a class="btn pri" href="#/drill/review" style="width:100%">重做全部 ${total} 題</a>` : `<div class="card empty">${ckStage("ck-sm")}<p>未有錯題。去任何一課撳「自我檢查」開始。</p></div>`}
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

// ---------- 溫卡（內建間隔重複） ----------
const DAY = 864e5;
function today() { const d = new Date(); return Math.floor((d - d.getTimezoneOffset() * 6e4) / DAY); }
function srsInit() {
  S.srs ||= {};
  S.srsCfg ||= { newPerDay: 20, readOnly: true, vol: "all" };
  if (!S.srsDay || S.srsDay.d !== today()) S.srsDay = { d: today(), n: 0 };
}
function cardIdsFor(lm) {
  const ids = [];
  for (let k = 1; k <= lm.n_quiz; k++) ids.push(`${lm.id}#q${k}`);
  for (let k = 1; k <= lm.n_cards; k++) ids.push(`${lm.id}#t${k}`);
  return ids;
}
function scopeLMs(cfg) {
  let lms = allLMs();
  if (cfg.vol !== "all") lms = lms.filter(l => l.vol === cfg.vol);
  if (cfg.readOnly) lms = lms.filter(l => S.opened[l.id] || S.done[l.id]);
  return lms;
}
function srsCounts(cfg) {
  const t = today();
  let due = 0, fresh = 0, learned = 0;
  for (const lm of scopeLMs(cfg)) for (const id of cardIdsFor(lm)) {
    const s = S.srs[id];
    if (!s) fresh++; else { learned++; if (s.due <= t) due++; }
  }
  const newToday = Math.max(0, Math.min(fresh, cfg.newPerDay - S.srsDay.n));
  return { due, fresh, newToday, learned };
}
// 簡化版 SM-2：1 唔記得、2 困難、3 記得、4 容易
function schedule(prev, r) {
  const s = prev ? { ...prev } : { ivl: 0, ease: 2.5, reps: 0, lapses: 0 };
  if (r === 1) { if (s.reps) s.lapses++; s.ivl = 0; s.ease = Math.max(1.3, s.ease - 0.2); }
  else if (r === 2) { s.ivl = s.ivl ? Math.max(s.ivl + 1, Math.round(s.ivl * 1.2)) : 1; s.ease = Math.max(1.3, s.ease - 0.15); }
  else if (r === 3) { s.ivl = s.ivl ? Math.max(s.ivl + 1, Math.round(s.ivl * s.ease)) : 1; }
  else { s.ivl = s.ivl ? Math.max(s.ivl + 2, Math.round(s.ivl * s.ease * 1.3)) : 4; s.ease += 0.15; }
  s.due = today() + s.ivl;
  s.reps++;
  return s;
}
function ivlLabel(ivl) {
  if (!ivl) return "稍後";
  if (ivl < 30) return `${ivl} 日`;
  if (ivl < 365) return `${(ivl / 30).toFixed(1).replace(/\.0$/, "")} 個月`;
  return `${(ivl / 365).toFixed(1).replace(/\.0$/, "")} 年`;
}
function clozeFront(html) {
  const m = html.match(/<strong>([\s\S]+?)<\/strong>/);
  if (!m || m[1].replace(/<[^>]+>/g, "").trim().length < 2) return null;
  return html.slice(0, m.index) + `<span class="blank">［ ? ］</span>` + html.slice(m.index + m[0].length);
}

async function viewSrs() {
  setTab("srs");
  await getModules();
  srsInit();
  const cfg = S.srsCfg;
  const c = srsCounts(cfg);
  const total = c.due + c.newToday;
  const t = today();
  const tomorrow = Object.values(S.srs).filter(s => s.due === t + 1).length;
  $app.innerHTML = `
    <h1>溫卡</h1>
    <p class="muted">間隔重複：答錯嘅卡會密啲出，記熟嘅卡會遲啲先再出。每日溫到期嘅卡就得。</p>
    <section class="card hero">
      <div class="stats">
        <div class="stat"><b>${c.due}</b><span>今日到期</span></div>
        <div class="stat"><b>${c.newToday}</b><span>今日新卡</span></div>
        <div class="stat"><b>${c.learned}</b><span>已學</span></div>
      </div>
      ${total
        ? `<a class="btn pri" href="#/srs/go">開始溫卡（${total} 張）</a>`
        : `${ckStage("ck-sm")}<p class="muted" style="margin:0;text-align:center">${c.learned || c.fresh ? `今日溫完 🎉 聽日有 ${tomorrow} 張到期。` : (cfg.readOnly ? "未有卡：先去讀一課，或者喺下面剔走「只出讀過嘅課」。" : "呢個範圍冇卡。")}</p>`}
    </section>
    <h2 class="t">設定</h2>
    <div class="card" style="display:grid;gap:12px">
      <label class="row" style="align-items:center"><span class="grow">範圍</span>
        <select id="vol" class="sel"><option value="all">全部十卷</option>${MODULES.map(v => `<option value="${v.vol}" ${cfg.vol === v.vol ? "selected" : ""}>V${volNum(v.vol)} ${esc(v.vol_zh)}</option>`).join("")}</select></label>
      <label class="row" style="align-items:center"><span class="grow">只出讀過嘅課<br><small class="muted">未讀嘅課唔會出新卡</small></span>
        <input id="ro" type="checkbox" ${cfg.readOnly ? "checked" : ""} style="width:22px;height:22px"></label>
      <label class="row" style="align-items:center"><span class="grow">每日新卡上限</span>
        <select id="npd" class="sel">${[10, 20, 30, 50, 100].map(n => `<option ${cfg.newPerDay === n ? "selected" : ""}>${n}</option>`).join("")}</select></label>
    </div>
    <h2 class="t">四個掣點用</h2>
    <div class="card" style="font-size:15px">
      <p style="margin-top:0"><b class="r1">唔記得</b>：今次溫卡稍後再出，記熟程度降低。</p>
      <p><b class="r2">困難</b>：諗得好辛苦先答到，間隔稍長。</p>
      <p><b class="r3">記得</b>：正常答到，間隔按熟練度拉長。</p>
      <p style="margin-bottom:0"><b class="r4">容易</b>：一睇就識，間隔拉得最長。</p>
    </div>
    ${c.learned ? `<p class="notice"><button class="btn" id="srsreset">清除全部溫卡紀錄</button></p>` : ""}`;
  const upd = () => { S.srsCfg = { vol: $("#vol").value, readOnly: $("#ro").checked, newPerDay: +$("#npd").value }; save(); viewSrs(); };
  ["#vol", "#ro", "#npd"].forEach(s => $(s).onchange = upd);
  const r = $("#srsreset");
  if (r) r.onclick = () => { if (confirm("清除全部溫卡紀錄？所有卡會變返新卡。")) { S.srs = {}; S.srsDay = { d: today(), n: 0 }; save(); viewSrs(); } };
}
const $ = s => document.querySelector(s);

async function viewSrsSession() {
  setTab("srs");
  await getModules();
  srsInit();
  const cfg = S.srsCfg, t = today();
  const lms = scopeLMs(cfg);
  const dueIds = [], newIds = [];
  let newLeft = Math.max(0, cfg.newPerDay - S.srsDay.n);
  for (const lm of lms) for (const id of cardIdsFor(lm)) {
    const s = S.srs[id];
    if (s && s.due <= t) dueIds.push(id);
    else if (!s && newLeft > 0) { newIds.push(id); newLeft--; }
  }
  dueIds.sort((a, b) => S.srs[a].due - S.srs[b].due);
  const ids = [...dueIds, ...newIds];
  if (!ids.length) { location.hash = "#/srs"; return; }
  $app.innerHTML = `<p class="muted pad">準備緊 ${ids.length} 張卡…</p>`;
  const need = [...new Set(ids.map(i => i.split("#")[0]))];
  const data = {};
  for (const id of need) data[id] = await getLM(id);
  const queue = ids.map(id => {
    const [lid, k] = id.split("#");
    const d = data[lid], n = +k.slice(1) - 1;
    const src = `V${volNum(d.vol)}-LM${String(d.num).padStart(2, "0")} ${d.title}`;
    if (k[0] === "q") {
      const q = d.quiz[n];
      return q && { id, lm: lid, sec: q.sec, src, kind: "自測", front: q.q,
        back: q.a || `<p class="muted">筆記冇附標準答案。對照筆記自評：</p>`, link: q.a && q.asec ? q.asec : q.sec };
    }
    const c = d.cards[n];
    if (!c) return null;
    const f = clozeFront(c.html);
    return { id, lm: lid, sec: c.sec, src, kind: "易錯", front: f || `<p class="muted">呢課有咩易錯位？</p>`,
      back: c.html, link: c.sec, cloze: !!f };
  }).filter(Boolean);

  let shown = false, doneN = 0;
  const startN = queue.length;
  function render() {
    if (!queue.length) {
      document.body.classList.remove("focus");
      const tomorrow = Object.values(S.srs).filter(s => s.due === t + 1).length;
      $app.innerHTML = `<div class="card empty donecard">${ckStage()}<h1>今日溫完 ♡</h1>
        <p>溫咗 ${doneN} 次 · 聽日有 ${tomorrow} 張到期</p><a class="btn pri" href="#/">返首頁</a></div>`;
      return;
    }
    const it = queue[0];
    const prev = S.srs[it.id];
    const opts = [1, 2, 3, 4].map(r => ({ r, ivl: schedule(prev, r).ivl }));
    const names = ["", "唔記得", "困難", "記得", "容易"];
    $app.innerHTML = `
      <div class="topbar"><a class="x" href="#/srs" aria-label="離開">${ICON.x}</a>${runBar(pct(startN - Math.min(startN, queue.length), startN))}<span class="cnt">剩 ${queue.length}</span></div>
      <section class="card qcard">
        <div class="qtag"><span><span class="chip">${it.kind}</span>${prev ? "" : ` <span class="chip new">新卡</span>`}</span><span>${esc(it.src)}</span></div>
        <div class="qbody">${shown && it.cloze ? it.back : it.front}</div>
        ${shown ? `<div class="ans">${it.cloze ? "" : it.back}<p><a href="#/lm/${it.lm}/${it.link}">↗ 打開筆記相關段落</a></p></div>` : ""}
      </section>
      <p class="muted kbd">鍵盤：空白鍵顯示答案，1–4 評分</p>
      <div class="dock"><div class="dock-in">
        ${shown
          ? `<div class="rate">${opts.map(o => `<button class="btn r${o.r}" data-r="${o.r}"><span>${names[o.r]}</span><small>${ivlLabel(o.ivl)}</small></button>`).join("")}</div>`
          : `<button class="btn pri grow" data-r="show">顯示答案</button>`}
      </div></div>`;
    $app.querySelectorAll("[data-r]").forEach(b => b.onclick = () => act(b.dataset.r));
  }
  function act(r) {
    if (!queue.length) return;
    if (r === "show") { shown = true; return render(); }
    if (!shown) return;
    const it = queue.shift(), n = +r;
    if (!S.srs[it.id]) S.srsDay.n++;
    S.srs[it.id] = schedule(S.srs[it.id], n); markActive();
    if (n === 1) queue.splice(Math.min(queue.length, 4), 0, it); // 唔記得：隔幾張再出
    doneN++; save();
    shown = false; render(); window.scrollTo(0, 0);
  }
  const onKey = e => {
    if (e.target.matches("input,select,textarea")) return;
    if (e.key === " " || e.key === "Enter") { e.preventDefault(); act(shown ? "3" : "show"); }
    else if (shown && ["1", "2", "3", "4"].includes(e.key)) act(e.key);
  };
  document.addEventListener("keydown", onKey);
  cleanup = () => document.removeEventListener("keydown", onKey);
  render();
}

// ---------- 頁面：Anki 卡組 ----------
async function viewAnki() {
  setTab("home");
  let idx;
  try {
    const r = await fetch("anki/index.json", { cache: "no-cache" });
    if (!r.ok) throw new Error();
    idx = await r.json();
  } catch {
    $app.innerHTML = `<div class="empty"><div class="big">📶</div><p>要連線先可以下載 Anki 卡組。</p><a class="btn" href="#/">返首頁</a></div>`;
    return;
  }
  const mb = b => (b / 1e6).toFixed(b < 1e6 ? 2 : 1) + " MB";
  const a = idx.all;
  $app.innerHTML = `
    <div class="crumb"><a href="#/">課程</a> › Anki 卡組</div>
    <h1>Anki 卡組</h1>
    <p class="muted">將自測題同易錯位匯入 Anki，用間隔重複記住。答錯嘅卡會密啲出，記熟嘅會遲啲先再出。</p>
    <section class="card hero">
      <div class="stats">
        <div class="stat"><b>${a.qa}</b><span>自測卡</span></div>
        <div class="stat"><b>${a.with_answer}</b><span>有答案</span></div>
        <div class="stat"><b>${a.cloze}</b><span>易錯填空卡</span></div>
      </div>
      <a class="btn pri" href="anki/${a.file}" download>⬇ 下載全部十卷（${mb(a.bytes)}）</a>
    </section>
    <h2 class="t">分卷下載</h2>
    <div class="list">${idx.volumes.map(v => `
      <a class="card lmrow" href="anki/${v.file}" download>
        <span class="num">V${volNum(v.vol)}</span>
        <span class="grow"><div class="ti">${esc(v.vol_zh)}</div><div class="en">${v.qa} 張自測 · ${v.cloze} 張易錯 · ${mb(v.bytes)}</div></span>
        <span class="chip">⬇</span>
      </a>`).join("")}</div>
    <h2 class="t">點樣匯入</h2>
    <div class="card note" style="margin-top:0">
      <h4>iPhone／iPad</h4>
      <ol>
        <li>喺 App Store 安裝 <strong>AnkiMobile Flashcards</strong>（收費）。</li>
        <li>撳上面下載掣，Safari 會將檔案存入「檔案」App。</li>
        <li>喺「檔案」App 撳個 <code>.apkg</code> 檔 → 分享 → 揀 <strong>Anki</strong>。</li>
      </ol>
      <h4>Android</h4>
      <ol><li>安裝免費嘅 <strong>AnkiDroid</strong>，下載後撳個 <code>.apkg</code> 檔就會匯入。</li></ol>
      <h4>Mac／Windows</h4>
      <ol><li>安裝免費嘅 Anki 桌面版，雙擊個 <code>.apkg</code> 檔匯入。</li></ol>
      <h4>更新卡組</h4>
      <p>筆記更新之後，再下載同一份卡組匯入就得。舊卡會更新內容，唔會重複，亦會保留你嘅溫習紀錄。</p>
      <h4>兩種卡</h4>
      <ul>
        <li><strong>自測卡</strong>：正面題目，背面答案。冇標準答案嘅題，背面有連結返去 App 對照筆記。</li>
        <li><strong>易錯填空卡</strong>：遮住每條易錯位嘅重點，要你自己諗返出嚟。</li>
      </ul>
    </div>`;
}

function notFound() { $app.innerHTML = `<div class="empty"><div class="big">🤔</div><p>搵唔到呢頁。</p><a class="btn" href="#/">返首頁</a></div>`; }

// ---------- 路由 ----------
let cleanup = null;
async function route() {
  if (cleanup) { cleanup(); cleanup = null; }
  const p = location.hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
  document.body.classList.toggle("focus", ["quiz", "cards", "drill"].includes(p[0]) || (p[0] === "srs" && p[1] === "go"));
  try {
    if (!p[0]) await viewHome();
    else if (p[0] === "vol") await viewVol(p[1]);
    else if (p[0] === "lm") await viewLM(p[1], p[2]);
    else if (p[0] === "quiz") await viewDrill("quiz", p[1]);
    else if (p[0] === "cards") await viewDrill("cards", p[1]);
    else if (p[0] === "drill" && p[1] === "review") await viewDrill("review");
    else if (p[0] === "review") await viewReview();
    else if (p[0] === "search") await viewSearch();
    else if (p[0] === "anki") await viewAnki();
    else if (p[0] === "srs" && p[1] === "go") await viewSrsSession();
    else if (p[0] === "srs") await viewSrs();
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

// 開 App 畫面：每次開 App 顯示一下 logo
(function splash() {
  try { if (sessionStorage.getItem("cfa-splash")) return; sessionStorage.setItem("cfa-splash", "1"); } catch { }
  const el = document.createElement("div");
  el.className = "splash";
  el.innerHTML = `<div class="ck-wrap">${ck("logo", "sp-logo")}</div>`;
  document.body.appendChild(el);
  setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 500); }, 1100);
})();

route();

// ── 完成一課慶祝：吉祥物跳兩輪草裙舞（約 4 秒），撳一下即可關閉 ──
// 圖片喺 mascot/（只存喺本機，唔上 git）；搵唔到圖片就靜靜跳過，唔影響標記完成。
const MASCOT = ["skirt", "body", "arm_L", "arm_R", "crown", "eye_L", "eye_R", "eye_L_closed", "eye_R_closed"];
let mascotReady = null;
function loadMascot() {
  if (!mascotReady) {
    mascotReady = Promise.all(MASCOT.map(n => new Promise((ok, bad) => {
      const im = new Image(); im.onload = ok; im.onerror = bad; im.src = `mascot/${n}.png`;
    }))).then(() => true, () => false);
  }
  return mascotReady;
}
async function celebrate() {
  if (document.querySelector(".mascot")) return;
  S.celebN = (S.celebN || 0) + 1; save();
  if (S.celebN % 2 === 0) {
    overlay(`<div class="m-bubble">♡ 完成一課！</div>${ckStage("ck-pop")}`, 4200);
    return;
  }
  if (!(await loadMascot())) return;
  const img = (n, cls = "") => `<img src="mascot/${n}.png" class="${cls}" alt="">`;
  const el = document.createElement("div");
  el.className = "mascot";
  el.setAttribute("role", "status");
  el.innerHTML = `
    <div class="m-bubble">🎉 完成一課！</div>
    <div class="m-stage" aria-hidden="true"><div class="m-root">
      <div class="m-skirt">${img("skirt")}</div>
      <div class="m-body">${img("body")}
        <div class="m-armL">${img("arm_L")}</div>
        <div class="m-armR">${img("arm_R")}</div>
        <div class="m-crown">${img("crown")}</div>
        ${img("eye_L", "m-open")}${img("eye_R", "m-open")}
        ${img("eye_L_closed", "m-closed")}${img("eye_R_closed", "m-closed")}
      </div>
    </div></div>`;
  document.body.appendChild(el);
  let gone = false;
  const close = () => {
    if (gone) return; gone = true;
    el.classList.add("out");
    setTimeout(() => el.remove(), 400);
  };
  el.addEventListener("click", close);
  setTimeout(close, 4200);
}
