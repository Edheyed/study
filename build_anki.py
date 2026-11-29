#!/usr/bin/env python3
"""由 public/data/ 產生 Anki 卡組（.apkg）。

先行 build.py，再行：
  .venv/bin/python build_anki.py

輸出到 public/anki/：
  CFA_L1_All.apkg          全部十卷
  CFA_L1_V1_Quants.apkg …  每卷一份
  index.json               App 下載頁用的清單

卡組結構：CFA L1 自學::V1 數量方法::LM01 金融資產回報
兩種卡：
  自測卡（問答）：正面題目，背面答案；冇答案就連去 App 相關段落
  易錯卡（填空）：遮住每條易錯位的第一個粗體重點
每張卡用固定 GUID，重新匯入會更新舊卡，唔會重複，亦唔會清走溫習紀錄。
"""
import json
import re
import sys
from pathlib import Path

import genanki

ROOT = Path(__file__).parent
DATA = ROOT / "public" / "data"
OUT = ROOT / "public" / "anki"
APP_URL = "https://edheyed.github.io/study/public/"

# 固定 ID：改咗會令 Anki 當成新卡款，唔好改
DECK_BASE_ID = 1_829_400_000
QA_MODEL_ID = 1_829_399_001
CLOZE_MODEL_ID = 1_829_399_002

CSS = """
.card{font-family:-apple-system,"PingFang TC","Noto Sans TC",sans-serif;font-size:18px;line-height:1.7;
  text-align:left;color:#1d1b19;background:#fbfaf8;max-width:720px;margin:0 auto;padding:4px}
.nightMode.card,.night_mode .card{color:#ebe8e3;background:#1c1e20}
.src{font-size:12px;color:#8a8580;margin-bottom:10px}
.src a{color:#8a3b12}.nightMode .src a{color:#e8a06a}
hr#answer{border:0;border-top:1px dashed #ccc;margin:14px 0}
pre{background:rgba(127,127,127,.12);border-radius:8px;padding:8px 10px;overflow-x:auto;font-size:14px;line-height:1.5}
code{font-family:ui-monospace,Menlo,monospace;font-size:.92em}
p code,li code{background:rgba(127,127,127,.12);padding:1px 4px;border-radius:4px}
table{border-collapse:collapse;font-size:14px;margin:8px 0}
th,td{border:1px solid rgba(127,127,127,.35);padding:4px 7px;vertical-align:top}
th{background:rgba(127,127,127,.1)}
.tw{overflow-x:auto}
blockquote{margin:8px 0;padding:6px 12px;border-left:4px solid #8a3b12;background:rgba(232,160,106,.12)}
.cloze{font-weight:700;color:#8a3b12}.nightMode .cloze{color:#e8a06a}
.none{color:#8a8580;font-size:15px}
"""

QA_MODEL = genanki.Model(
    QA_MODEL_ID, "CFA 自學 · 問答",
    fields=[{"name": "Question"}, {"name": "Answer"}, {"name": "Source"}],
    templates=[{
        "name": "自測",
        "qfmt": '<div class="src">{{Source}}</div>{{Question}}',
        "afmt": '{{FrontSide}}<hr id="answer">{{Answer}}',
    }],
    css=CSS,
)

CLOZE_MODEL = genanki.Model(
    CLOZE_MODEL_ID, "CFA 自學 · 易錯填空",
    fields=[{"name": "Text"}, {"name": "Source"}],
    templates=[{
        "name": "易錯",
        "qfmt": '<div class="src">⚠️ 易錯位 · {{Source}}</div>{{cloze:Text}}',
        "afmt": '<div class="src">⚠️ 易錯位 · {{Source}}</div>{{cloze:Text}}',
    }],
    css=CSS,
    model_type=genanki.Model.CLOZE,
)

VOL_EN = {
    "V1_Quants": "Quants", "V2_Econ": "Econ", "V3_CorpFin": "CorpFin", "V4_FSA": "FSA",
    "V5_Equities": "Equities", "V6_FI": "FI", "V7_Derivs": "Derivs", "V8_Alts": "Alts",
    "V9_PortConstr": "PortConstr", "V10_Ethics": "Ethics",
}


def vnum(vol):
    return int(re.match(r"V(\d+)", vol).group(1))


def link(lm_id, sec, text):
    return f'<a href="{APP_URL}#/lm/{lm_id}/{sec}">{text}</a>'


def make_cloze(html):
    """遮住第一個 <strong>…</strong>。冇粗體就返回 None。"""
    m = re.search(r"<strong>(.+?)</strong>", html, re.S)
    if not m:
        return None
    inner = m.group(1)
    if "}}" in inner or "::" in inner or len(re.sub(r"<[^>]+>", "", inner).strip()) < 2:
        return None
    return html[: m.start()] + "<strong>{{c1::" + inner + "}}</strong>" + html[m.end():]


def build():
    modules = json.loads((DATA / "modules.json").read_text(encoding="utf-8"))
    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob("*.apkg"):
        old.unlink()

    all_decks, index = [], {"app_url": APP_URL, "volumes": []}
    totals = {"qa": 0, "cloze": 0, "with_answer": 0}

    for v in modules:
        vol_decks, vq, vc = [], 0, 0
        for lm in v["lms"]:
            d = json.loads((DATA / "lm" / f'{lm["id"]}.json').read_text(encoding="utf-8"))
            n = vnum(v["vol"])
            name = f'CFA L1 自學::V{n:02d} {v["vol_zh"]}::LM{lm["num"]:02d} {lm["title"]}'
            deck = genanki.Deck(DECK_BASE_ID + n * 100 + lm["num"], name)
            tags = [f"V{n}", f'V{n}-LM{lm["num"]:02d}']
            src_title = f'V{n}-LM{lm["num"]:02d} {lm["title"]}'

            for q in d["quiz"]:
                if q["a"]:
                    ans = q["a"] + f'<p class="none">{link(lm["id"], q.get("asec") or q["sec"], "↗ 喺 App 打開解答")}</p>'
                    totals["with_answer"] += 1
                else:
                    ans = f'<p class="none">筆記冇附標準答案。{link(lm["id"], q["sec"], "↗ 喺 App 打開相關段落")}，對照筆記自評。</p>'
                deck.add_note(genanki.Note(
                    model=QA_MODEL,
                    fields=[q["q"], ans, link(lm["id"], q["sec"], src_title)],
                    tags=tags + ["自測"],
                    guid=genanki.guid_for("cfa-l1", q["id"]),
                ))
                vq += 1

            for c in d["cards"]:
                cz = make_cloze(c["html"])
                src = link(lm["id"], c["sec"], src_title)
                if cz:
                    deck.add_note(genanki.Note(
                        model=CLOZE_MODEL, fields=[cz, src], tags=tags + ["易錯"],
                        guid=genanki.guid_for("cfa-l1", c["id"]),
                    ))
                else:
                    # 冇粗體重點可遮：做成問答卡
                    deck.add_note(genanki.Note(
                        model=QA_MODEL,
                        fields=["呢課有咩易錯位？（提示：見來源段落）", c["html"], src],
                        tags=tags + ["易錯"],
                        guid=genanki.guid_for("cfa-l1", c["id"]),
                    ))
                vc += 1

            if deck.notes:
                vol_decks.append(deck)

        fname = f'CFA_L1_V{vnum(v["vol"])}_{VOL_EN.get(v["vol"], v["vol"])}.apkg'
        if vol_decks:
            genanki.Package(vol_decks).write_to_file(OUT / fname)
            index["volumes"].append({
                "vol": v["vol"], "vol_zh": v["vol_zh"], "file": fname,
                "qa": vq, "cloze": vc, "bytes": (OUT / fname).stat().st_size,
            })
        all_decks.extend(vol_decks)
        totals["qa"] += vq
        totals["cloze"] += vc

    genanki.Package(all_decks).write_to_file(OUT / "CFA_L1_All.apkg")
    index["all"] = {"file": "CFA_L1_All.apkg", **totals,
                    "bytes": (OUT / "CFA_L1_All.apkg").stat().st_size}
    (OUT / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=1), encoding="utf-8")

    mb = index["all"]["bytes"] / 1e6
    print(f'✓ {totals["qa"]} 張自測卡（{totals["with_answer"]} 張有答案）、{totals["cloze"]} 張易錯卡')
    print(f'  全部：{OUT / "CFA_L1_All.apkg"}（{mb:.1f} MB）；另有 {len(index["volumes"])} 份分卷')


if __name__ == "__main__":
    if not (DATA / "modules.json").exists():
        sys.exit("先行 build.py 產生 public/data/")
    build()
