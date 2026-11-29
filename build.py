#!/usr/bin/env python3
"""將「CFA_L1_2027_繁中筆記_總冊.html」拆成 App 用的資料檔。

用法：
  python3 build.py <總冊.html> [--exclude-practice]

輸出到 public/data/：
  modules.json      全部卷與課的目錄
  lm/<id>.json      每課的內容 HTML、段落清單、自我檢查題、易錯位卡
  search.json       全文搜尋用的純文字（每段一條）

--exclude-practice 會刪除「Practice Problems／PP」段落。
這些段落引用 CFA Institute 原文練習題，公開發佈前應該刪除。
"""
import html
import json
import re
import sys
from html.parser import HTMLParser
from pathlib import Path

VOID = {"br", "hr", "img", "input", "meta", "link", "col", "wbr"}
VOL_ZH = {
    "V1_Quants": "數量方法", "V2_Econ": "經濟學", "V3_CorpFin": "公司發行人",
    "V4_FSA": "財務報表分析", "V5_Equities": "權益投資", "V6_FI": "固定收益",
    "V7_Derivs": "衍生工具", "V8_Alts": "另類投資", "V9_PortConstr": "組合管理",
    "V10_Ethics": "道德與專業標準",
}
CATALOG = Path.home() / ".claude/skills/cfa-learn/references/catalog.json"


# ---------- 簡單 DOM ----------
class Node:
    def __init__(self, tag, attrs=None, parent=None):
        self.tag, self.attrs, self.parent, self.children = tag, attrs or [], parent, []

    def text(self):
        out = []
        for c in self.children:
            out.append(c if isinstance(c, str) else c.text())
        return "".join(out)

    def html(self):
        if self.tag is None:
            return "".join(to_html(c) for c in self.children)
        a = "".join(f' {k}="{html.escape(v or "", quote=True)}"' for k, v in self.attrs)
        if self.tag in VOID:
            return f"<{self.tag}{a}>"
        return f"<{self.tag}{a}>" + "".join(to_html(c) for c in self.children) + f"</{self.tag}>"

    def elems(self):
        return [c for c in self.children if isinstance(c, Node)]


def to_html(n):
    return html.escape(n, quote=False) if isinstance(n, str) else n.html()


class Builder(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = Node(None)
        self.cur = self.root

    def handle_starttag(self, tag, attrs):
        n = Node(tag, attrs, self.cur)
        self.cur.children.append(n)
        if tag not in VOID:
            self.cur = n

    def handle_startendtag(self, tag, attrs):
        self.cur.children.append(Node(tag, attrs, self.cur))

    def handle_endtag(self, tag):
        n = self.cur
        while n is not None and n.tag != tag:
            n = n.parent
        if n is not None and n.parent is not None:
            self.cur = n.parent

    def handle_data(self, data):
        self.cur.children.append(data)


def parse(fragment):
    b = Builder()
    b.feed(fragment)
    b.close()
    return b.root


# ---------- 分類 ----------
def classify(title):
    t = title
    if re.search(r"自我檢查|自我檢核|自我檢測|自測|Self[- ]?check", t, re.I):
        return "selfcheck"
    if re.fullmatch(r"(參考)?(答案|解答)(（.*）)?", t):
        return "answers"
    if re.search(r"Practice Problems|練習題|\bPP\d", t):
        return "practice"
    if "易錯" in t:
        return "traps"
    if "公式" in t:
        return "formulas"
    if "覆蓋核對" in t:
        return "coverage"
    return "teach"


def clean_text(s):
    return re.sub(r"\s+", " ", s).strip()


# ---------- 單課 ----------
def build_module(mod_id, fragment, exclude_practice):
    root = parse(fragment)
    section = next((e for e in root.elems() if e.tag == "section"), root)
    nodes = section.children

    # 以 h2／h3 切段（第一個 h2 是課題名，不切）
    sections, cur = [], {"title": "導言", "kind": "intro", "nodes": []}
    seen_title_h2 = False
    for n in nodes:
        if isinstance(n, Node) and n.tag in ("h2", "h3"):
            if n.tag == "h2" and not seen_title_h2:
                seen_title_h2 = True
                cur["nodes"].append(n)
                continue
            sections.append(cur)
            title = clean_text(n.text())
            cur = {"title": title, "kind": classify(title), "nodes": [n]}
        else:
            cur["nodes"].append(n)
    sections.append(cur)
    sections = [s for s in sections if any(isinstance(n, Node) for n in s["nodes"])]
    if exclude_practice:
        sections = [s for s in sections if s["kind"] != "practice"]

    out_html, toc, quiz, cards, search = [], [], [], [], []
    for i, s in enumerate(sections):
        sid = f"s{i}"
        body = "".join(to_html(n) for n in s["nodes"])
        out_html.append(f'<div class="sec" id="{sid}" data-kind="{s["kind"]}">{body}</div>')
        if s["kind"] != "intro":
            toc.append({"id": sid, "title": s["title"], "kind": s["kind"]})
        text = clean_text(" ".join(n if isinstance(n, str) else n.text() for n in s["nodes"]))
        if text:
            search.append({"lm": mod_id, "sec": sid, "title": s["title"], "text": text})

        if s["kind"] == "selfcheck":
            nxt = sections[i + 1] if i + 1 < len(sections) else None
            ans_nodes = nxt["nodes"] if nxt and nxt["kind"] == "answers" else None
            quiz.extend(extract_quiz(s["nodes"], sid, ans_nodes, f"s{i + 1}" if ans_nodes else None))
        elif s["kind"] == "traps":
            for ol in (n for n in s["nodes"] if isinstance(n, Node) and n.tag in ("ol", "ul")):
                for li in ol.elems():
                    if li.tag == "li":
                        cards.append({"html": "".join(to_html(c) for c in li.children), "sec": sid})

    for k, q in enumerate(quiz):
        q["id"] = f"{mod_id}#q{k + 1}"
    for k, c in enumerate(cards):
        c["id"] = f"{mod_id}#t{k + 1}"
    title_h1 = next((clean_text(n.text()) for n in nodes if isinstance(n, Node) and n.tag == "h2"), "")
    return {"html": "".join(out_html), "toc": toc, "quiz": quiz, "cards": cards, "h2": title_h1}, search


NUM_RE = re.compile(r"^\s*(?:Q\s*)?(\d{1,3})[.．、)]")


def numbered_items(nodes):
    """把一段內容拆成題目／答案清單：[(題號或 None, html)]。
    支援 <ol><li> 清單，以及「<p><strong>1.</strong> …」的編號段落。"""
    elems = [n for n in nodes if isinstance(n, Node)]
    if elems and elems[0].tag in ("h2", "h3"):
        elems = elems[1:]
    # 遇到 hr／h4 就停：之後通常係「覆蓋核對」等非題目內容
    cut = next((i for i, e in enumerate(elems) if e.tag in ("hr", "h4") and i > 0), len(elems))
    lists = [e for e in elems[:cut] if e.tag in ("ol", "ul")]
    numbered_p = [e for e in elems if e.tag == "p" and NUM_RE.match(e.text())]
    items = []
    if lists and len(numbered_p) < 2:
        k = 0
        for e in lists:
            for li in e.elems():
                if li.tag == "li":
                    k += 1
                    items.append((k, "".join(to_html(c) for c in li.children)))
        return items
    cur = None
    for e in elems:
        m = NUM_RE.match(e.text()) if e.tag == "p" else None
        if m:
            cur = [int(m.group(1)), [e]]
            items.append(cur)
        elif e.tag in ("hr", "h4", "h5"):
            cur = None
        elif cur is not None:
            cur[1].append(e)
    return [(n, "".join(to_html(x) for x in parts)) for n, parts in items]


def extract_quiz(nodes, sid, ans_nodes=None, ans_sid=None):
    """三種格式：
    1. 題目段落 + <details> 答案（V4）
    2. 題目清單，下一段「答案／解答」按題號配對（V8–V10）
    3. 題目清單，冇答案（V1–V7）
    """
    elems = [n for n in nodes if isinstance(n, Node)][1:]
    if any(e.tag == "details" for e in elems):
        items, buf = [], []
        for e in elems:
            if e.tag == "details":
                ans = "".join(to_html(c) for c in e.children if not (isinstance(c, Node) and c.tag == "summary"))
                q = "".join(to_html(b) for b in buf).strip()
                if q:
                    items.append({"q": q, "a": ans, "sec": sid})
                buf = []
            elif e.tag in ("hr", "h4", "h5"):
                buf = []
            else:
                buf.append(e)
        return items
    qs = numbered_items(nodes)
    answers = dict(numbered_items(ans_nodes)) if ans_nodes else {}
    return [{"q": q, "a": answers.get(n), "sec": sid, "asec": ans_sid} for n, q in qs]


# ---------- 主程式 ----------
def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    exclude_practice = "--exclude-practice" in sys.argv
    if not args:
        sys.exit(__doc__)
    src = Path(args[0]).read_text(encoding="utf-8")
    catalog = {}
    if CATALOG.exists():
        for lm in json.loads(CATALOG.read_text(encoding="utf-8"))["lms"]:
            catalog[f'{lm["vol"]}-LM{lm["num"]:02d}'] = lm

    parts = re.split(r'(?=<section class="mod" data-mod=")', src)
    out = Path(__file__).parent / "public" / "data"
    (out / "lm").mkdir(parents=True, exist_ok=True)

    vols, all_search = {}, []
    for p in parts:
        m = re.match(r'<section class="mod" data-mod="([^"]+)">', p)
        if not m:
            continue
        mod_id = m.group(1)
        frag = p[: p.find("</section>") + len("</section>")]
        data, search = build_module(mod_id, frag, exclude_practice)
        vol, lmnum = mod_id.rsplit("-LM", 1)
        cat = catalog.get(mod_id, {})
        meta = {
            "id": mod_id,
            "vol": vol,
            "num": int(lmnum),
            "title": cat.get("title_zh") or data["h2"],
            "title_en": cat.get("title_en", ""),
            "hours": cat.get("est_hours"),
            "n_quiz": len(data["quiz"]),
            "n_cards": len(data["cards"]),
        }
        (out / "lm" / f"{mod_id}.json").write_text(
            json.dumps({**meta, **data}, ensure_ascii=False), encoding="utf-8")
        vols.setdefault(vol, []).append(meta)
        all_search.extend(search)

    def vol_key(v):
        return int(re.match(r"V(\d+)", v).group(1))

    modules = [
        {"vol": v, "vol_zh": VOL_ZH.get(v, v), "lms": sorted(lms, key=lambda x: x["num"])}
        for v, lms in sorted(vols.items(), key=lambda kv: vol_key(kv[0]))
    ]
    (out / "modules.json").write_text(json.dumps(modules, ensure_ascii=False), encoding="utf-8")
    (out / "search.json").write_text(json.dumps(all_search, ensure_ascii=False), encoding="utf-8")

    n_lm = sum(len(v["lms"]) for v in modules)
    n_q = sum(m["n_quiz"] for v in modules for m in v["lms"])
    n_c = sum(m["n_cards"] for v in modules for m in v["lms"])
    print(f"✓ {len(modules)} 卷、{n_lm} 課、{n_q} 條自我檢查題、{n_c} 張易錯位卡")
    print(f"  practice 段落：{'已刪除' if exclude_practice else '保留（公開發佈前請加 --exclude-practice）'}")
    print(f"  輸出：{out}")


if __name__ == "__main__":
    main()
