"""Render: IR + enrich + translations → self-contained transcript / summary pages."""
import html
import json
import os
import re
from pathlib import Path
from urllib.parse import quote

from tc_common import ends_sentence, fmt_dur, fmt_ts, is_cjk_lang, is_rtl, lang_name, same_lang, text_units
from tc_template import TPL, render

N_SPEAKER_COLORS = 6  # --spk-0 … --spk-5 in base.css, defined per theme
GAP_MS, BIG_GAP_MS = 15_000, 60_000
AUDIO_EXT = {".mp3", ".m4a", ".wav", ".flac", ".aac", ".ogg", ".opus"}
MAX_REVISIONS = 6  # matches textcast-chat-axi revisionPalette() length


def load_bundles() -> dict:
    return json.loads((TPL / "i18n.json").read_text(encoding="utf-8"))


def ui_locale(code: str | None, bundles: dict) -> str:
    """Pick the UI string bundle for a language; languages without a bundle fall back to English."""
    c = (code or "").lower()
    if c.startswith("zh"):
        return "zh-Hant" if any(t in c for t in ("tw", "hk", "mo", "hant")) else "zh"
    base = c.split("-")[0]
    return base if base in bundles else "en"


def esc(text) -> str:
    return html.escape(str(text or "").strip(), quote=True)


def md_inline(text: str) -> str:
    s = esc(text)
    s = re.sub(r"`([^`]+)`", r"<code>\1</code>", s)
    return re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", s)


# ---------------------------------------------------------------- shared context

class Ctx:
    def __init__(self, ir: dict, enrich: dict, tr: dict, out_dir: Path, links: dict):
        """out_dir: folder the page is written to (local media paths are made relative to it).
        links: {"transcript": file|None, "summary": file|None, "index": path|None} relative to out_dir."""
        self.ir, self.enrich, self.tr, self.out_dir, self.links = ir, enrich, tr, out_dir, links
        self.meta = ir["meta"]
        self.segs = ir["segments"]
        self.timed = self.meta["has_timestamps"]
        self.long = (self.meta.get("duration_ms") or 0) >= 3600_000
        self.src_lang = enrich["source_lang"]
        self.tgt_lang = enrich["target_lang"]
        self.translated = not same_lang(self.src_lang, self.tgt_lang)
        self.modes = ["tgt", "bi", "src"] if self.translated else ["src"]
        # UI chrome follows the language the analysis is written in (the target), not the source
        self.ui_lang = enrich.get("ui_lang") or self.tgt_lang
        bundles = load_bundles()
        self.locale = ui_locale(self.ui_lang, bundles)
        if self.locale == "en" and not self.ui_lang.lower().startswith("en"):
            self.ui_lang = "en"  # no bundle for this language: the page chrome is English, say so
        self.s = {**bundles["en"], **bundles[self.locale]}
        self.player = self._player()
        self.speaker = self._speakers()
        ps = enrich.get("paragraphs")
        self.para_starts = {i for i in ps if isinstance(i, int)} if isinstance(ps, list) and ps else None
        self._init_revisions()
        self._init_notes()

    def _init_revisions(self) -> None:
        self.seg_rev: dict[int, str] = {}
        self.topic_rev: dict[int, str] = {}
        self.note_rev: dict[str, str] = {}
        raw = self.enrich.get("revisions")
        if not isinstance(raw, list):
            self.revisions = []
            return
        valid = []
        seen = set()
        for entry in raw:
            if not isinstance(entry, dict):
                continue
            rid = str(entry.get("id") or "").strip()
            if not rid or len(rid) > 60 or any(ch.isspace() for ch in rid) or rid in seen:
                continue
            seen.add(rid)
            valid.append(entry)
        # Keep the newest MAX_REVISIONS so every entry gets a distinct swatch in textcast-chat-axi
        kept = valid[-MAX_REVISIONS:]
        self.revisions = [
            {
                "id": str(r["id"]).strip(),
                "label": str(r.get("label") or r["id"]).strip()[:80],
                "timestamp": str(r.get("timestamp") or "").strip()[:40],
                "summary": str(r.get("summary") or "").strip()[:400],
            }
            for r in kept
        ]
        for r in kept:
            rid = str(r["id"]).strip()
            for sid in r.get("segs") or []:
                if isinstance(sid, int) and 0 <= sid < len(self.segs):
                    self.seg_rev[sid] = rid
            for tnum in r.get("topics") or []:
                if isinstance(tnum, int) and tnum >= 1:
                    self.topic_rev[tnum] = rid
            for nid in r.get("notes") or []:
                if nid:
                    self.note_rev[str(nid).strip()] = rid

    def _init_notes(self) -> None:
        """Margin notes pinned to specific segments (`enrich.notes`)."""
        self.notes_by_seg: dict[int, list[dict]] = {}
        raw = self.enrich.get("notes")
        if not isinstance(raw, list) or not raw:
            return
        valid = [
            n for n in raw
            if isinstance(n, dict)
            and isinstance(n.get("seg"), int)
            and 0 <= n["seg"] < len(self.segs)
            and str(n.get("answer") or "").strip()
        ]
        valid.sort(key=lambda n: n["seg"])
        used_ids = set()
        for idx, n in enumerate(valid, 1):
            raw_id = str(n.get("id") or f"note-{idx}").strip()
            nid = re.sub(r"[^A-Za-z0-9_-]", "-", raw_id) or f"note-{idx}"
            if not nid[0].isalpha():
                nid = f"note-{nid}"
            while nid in used_ids:
                nid = f"{nid}-{idx}"
            used_ids.add(nid)
            ans_paras = [p.strip() for p in str(n["answer"]).splitlines() if p.strip()]
            rev_id = self.note_rev.get(nid) or self.note_rev.get(raw_id) or ""
            item = {
                "num": idx,
                "id": nid,
                "seg": n["seg"],
                "badge": f"{self.t('notes_label')} {idx:02d}",
                "quote": str(n.get("quote") or "").strip(),
                "question": str(n.get("question") or "").strip(),
                "answer_paras": [{"text_html": md_inline(p)} for p in ans_paras],
                "rev_attr_html": f' data-textcast-revision="{esc(rev_id)}"' if rev_id else "",
            }
            self.notes_by_seg.setdefault(n["seg"], []).append(item)

    def ts(self, ms) -> str:
        return fmt_ts(ms, self.long)

    def topics(self):
        topics = self.enrich["topics"]
        for k, t in enumerate(topics):
            end = topics[k + 1]["from_seg"] if k + 1 < len(topics) else len(self.segs)
            yield k + 1, t, self.segs[t["from_seg"]:end]

    def span(self, segs) -> str:
        if self.timed:
            return f"{self.ts(segs[0]['start_ms'])} – {self.ts(segs[-1]['end_ms'])}"
        return f"¶ {segs[0]['id'] + 1}–{segs[-1]['id'] + 1}"

    def _player(self):
        m = self.meta
        if not self.timed:
            return None
        if m.get("media_file"):
            rel = os.path.relpath(Path(m["media_file"]).resolve(), self.out_dir.resolve())
            kind = "audio" if Path(rel).suffix.lower() in AUDIO_EXT else "video"
            return {"kind": kind, "src": quote(Path(rel).as_posix())}
        if m["source_type"] == "youtube" and m.get("video_id"):
            return {"kind": "youtube", "id": m["video_id"]}
        if m["source_type"] == "bilibili" and m.get("video_id"):
            return {"kind": "bilibili", "id": m["video_id"], "page": m.get("bili_page", 1)}
        if m["source_type"] == "spotify" and m.get("video_id"):
            return {"kind": "spotify", "id": m["video_id"]}
        return None

    def _speakers(self) -> list:
        names = [None] * len(self.segs)
        ranges = self.enrich.get("speakers") or []
        for k, sp in enumerate(ranges):
            end = ranges[k + 1]["from_seg"] if k + 1 < len(ranges) else len(self.segs)
            for i in range(sp["from_seg"], end):
                names[i] = sp.get("name")
        order = list(dict.fromkeys(n for n in names if n))
        self.colors = {n: f"var(--spk-{i % N_SPEAKER_COLORS})" for i, n in enumerate(order)}
        return names

    def text(self, seg, side: str) -> str:
        return seg["text"] if side == "src" else self.tr.get(str(seg["id"]), "")

    def t(self, key: str, **kw) -> str:
        return self.s[key].format(**kw) if kw else self.s[key]

    def lang(self, side: str) -> str:
        return self.src_lang if side == "src" else self.tgt_lang


# ---------------------------------------------------------------- shared page context

def ui_context(t, ui_lang: str) -> dict:
    """Values every template needs: document language/direction, appearance controls, colon."""
    return {
        "html_lang": ui_lang,
        "html_dir": "rtl" if is_rtl(ui_lang) else "ltr",
        "theme_label": t("theme_label"),
        "theme_labels": "|".join(t("theme_" + th) for th in ("light", "snow", "sepia", "rose", "dark", "midnight")),
        "aa_label": t("aa_label"),
        "font_label": t("font_label"),
        "font_labels": "|".join(t("font_" + fn) for fn in ("serif", "sans", "kai")),
        "size_label": t("size_label"),
        "size_labels": "|".join(t("size_" + sz) for sz in ("sm", "md", "lg")),
        "colon": t("colon").replace(" ", "\u00a0"),
    }


def data_json(data) -> str:
    return json.dumps(data, ensure_ascii=False).replace("</", "<\\/")


def page_context(c: Ctx) -> dict:
    """Hero, navigation and footer values shared by the transcript and summary templates."""
    m, e, L = c.meta, c.enrich, c.links
    title = e.get("title") or m.get("title") or c.t("untitled")
    # Keep a CJK subtitle together when the line breaks after a full-width colon.
    heading, colon, subtitle = title.partition("：")
    title_html = esc(title)
    if colon and len(heading) >= 4 and len(subtitle) >= 4:
        title_html = f"<span>{esc(heading)}：</span><span>{esc(subtitle)}</span>"
    src = c.s.get(f"src_{m['source_type']}", m["source_type"])
    date = m.get("upload_date") or ""
    if re.fullmatch(r"\d{8}", date):
        date = f"{date[:4]}-{date[4:6]}-{date[6:]}"
    dur = fmt_dur(m["duration_ms"]) if m.get("duration_ms") else ""
    url = m.get("source_url") or ""
    arrow = "←" if is_rtl(c.ui_lang) else "→"
    langs = (f"{lang_name(c.src_lang)} {arrow} {lang_name(c.tgt_lang)}" if c.translated
             else lang_name(c.src_lang))
    tokens = [("tok_speakers", " / ".join(c.colors), False),
              ("tok_textsrc", c.s.get("badge_" + str(m.get("subtitle_kind")), ""), True),
              ("tok_lang", langs, False)]
    code = lambda x: f"<code>{esc(x)}</code>"  # noqa: E731
    kind = c.s.get("badge_" + str(m.get("subtitle_kind")), "")
    prov_src = {
        "youtube": lambda: c.t("prov_youtube", track=code(m.get("subtitle_lang")), kind=kind, tool=esc(m.get("fetcher", "yt-dlp"))),
        "bilibili": lambda: c.t("prov_bilibili", track=code(m.get("subtitle_lang")), kind=kind, tool=esc(m.get("fetcher", "yt-dlp"))),
        "spotify": lambda: c.t("prov_spotify", kind=kind, tool=esc(m.get("fetcher", "base-spotify-transcript"))),
        "subtitle": lambda: c.t("prov_subtitle", file=code(Path(m.get("subtitle_file", "")).name)),
        "text": lambda: c.t("prov_text", file=code(Path(m.get("text_file", "")).name)),
    }.get(m["source_type"], lambda: "")()
    cover = (c.t("cover_timed", cues=len(c.ir["cues"]), segs=len(c.segs)) if c.timed
             else c.t("cover_text", segs=len(c.segs)))
    tr = c.t("tr_done", lang=lang_name(c.tgt_lang)) if c.translated else c.t("tr_none")
    return {
        **ui_context(c.t, c.ui_lang),
        "page_title": title,
        "title_html": title_html,
        "page_description": e.get("tagline") or title,
        "eyebrow": " · ".join(x for x in (src, m.get("uploader"), date, dur) if x),
        "index_href": L.get("index") or "",
        "nav_index": c.t("nav_index"),
        "summary_href": L.get("summary") or "",
        "summary_label": c.t("nav_summary"),
        "transcript_href": L.get("transcript") or "",
        "transcript_label": c.t("nav_transcript"),
        "origin_href": url,
        "origin_label": c.t("origin_link"),
        "content_lang": c.tgt_lang,
        "content_dir": "rtl" if is_rtl(c.tgt_lang) else "ltr",
        "title": title,
        "tagline": e.get("tagline") or "",
        "has_tokens": any(v for _, v, _ in tokens),
        "tokens": [{"label": c.t(k), "value": v, "badge": badge, "kind": k} for k, v, badge in tokens if v],
        "has_revisions": bool(c.revisions),
        "revisions_html": data_json(c.revisions) if c.revisions else "",
        "prov_title": c.t("prov_title"),
        "_prov": [("prov_source", prov_src), ("prov_cover", esc(cover)), ("prov_translate", esc(tr))],
    }


def prov_rows(c: Ctx, base: dict, extra: str) -> list:
    rows = base.pop("_prov") + ([("prov_note", extra)] if extra else [])
    return [{"label": c.t(k), "value_html": v} for k, v in rows]


def topic_list(c: Ctx, href=None) -> list:
    out = []
    for n, t, segs in c.topics():
        rev = c.topic_rev.get(n, "")
        out.append({
            "num": n,
            "num_label": f"{n:02d}",
            "title": t["title"],
            "brief": t.get("brief") or "",
            "has_brief": bool(t.get("brief")),
            "span": c.span(segs),
            "start_ts": c.ts(segs[0]["start_ms"]) if c.timed else f"¶ {segs[0]['id'] + 1}",
            "href": href(n) if href else "",
            "rev_attr_html": f' data-textcast-revision="{esc(rev)}"' if rev else "",
            "_t": t,
            "_segs": segs,
        })
    return out


# ---------------------------------------------------------------- transcript page

def group_paragraphs(c: Ctx, segs: list, prev_end):
    """Yield ('gap', prev_end, seg) or ('para', [segs]).

    Paragraphs are only line breaks between whole segments, so no text is ever dropped. If you
    wrote `enrich.paragraphs` (segment ids that open a paragraph) those win; otherwise a reading-rhythm
    heuristic is used. Topic boundaries, caption gaps and enrich.speakers always break. A speaker
    change in the captions (seg["turn"]) is only a soft hint, never a rule on its own.
    """
    starts = c.para_starts
    cur = []
    for seg in segs:
        gap = c.timed and prev_end is not None and seg["start_ms"] - prev_end >= GAP_MS
        brk = not c.timed or gap or (cur and c.speaker[seg["id"]] != c.speaker[cur[-1]["id"]])
        if cur and not brk and starts is not None:
            brk = seg["id"] in starts
        elif cur and not brk and c.timed:
            units = sum(text_units(s["text"]) for s in cur)
            pause = seg["start_ms"] - prev_end
            brk = ((seg.get("turn") and units >= 120)                           # new speaker, enough said
                   or (pause >= 2500 and units >= 200)                           # a breath, then new thought
                   or (units >= 420 and ends_sentence(cur[-1]["text"]))          # long enough
                   or len(cur) >= 6)
        if cur and brk:
            yield "para", cur
            cur = []
        if gap:
            yield "gap", prev_end, seg
        cur.append(seg)
        prev_end = seg["end_ms"] if c.timed else None
    if cur:
        yield "para", cur


ROW = {"is_gap": False, "is_turn": False, "is_para": False}


def text_block(c: Ctx, group: list, side: str, col_cls: str) -> dict:
    """Single-DOM paragraph column (`col-tgt` or `col-src`).
    Each segment gets one canonical id (`seg<id>-<side>`) across the entire document."""
    lang = c.lang(side)
    sep = "" if is_cjk_lang(lang) else " "
    mark_rev = side == "tgt" or not c.translated
    segs = []
    for k, s in enumerate(group):
        rev = c.seg_rev.get(s["id"], "") if mark_rev else ""
        nrefs = c.notes_by_seg.get(s["id"], [])
        segs.append({
            "sep": sep if k else "",
            "id": s["id"],
            "uid": f"seg{s['id']}-{side}",
            "text": c.text(s, side),
            "t": f"{c.ts(s['start_ms'])}–{c.ts(s['end_ms'])}" if c.timed else "",
            "start": c.ts(s["start_ms"]) if c.timed else "",
            "rev_attr_html": f' data-textcast-revision="{esc(rev)}"' if rev else "",
            "note_refs": [{"segment": s["id"], "num": nt["num"], "id": nt["id"], "badge": nt["badge"]} for nt in nrefs],
        })
    return {
        "cls": f"txt {'cjk' if is_cjk_lang(lang) else 'latin'} {col_cls}",
        "lang": lang,
        "segs": segs,
    }


def flow_rows(c: Ctx, segs: list, prev_end) -> list:
    rows, last_speaker = [], None
    for item in group_paragraphs(c, segs, prev_end):
        if item[0] == "gap":
            prev, seg = item[1], item[2]
            gap = seg["start_ms"] - prev
            rows.append({**ROW, "is_gap": True, "gap_cls": "prominent" if gap >= BIG_GAP_MS else "",
                         "gap_note": c.enrich.get("gap_notes", {}).get(str(seg["id"])) or c.t("gap_default"),
                         "gap_from": c.ts(prev), "gap_to": c.ts(seg["start_ms"]),
                         "gap_span": c.t("gap_span", dur=fmt_dur(gap))})
            last_speaker = None
            continue
        group = item[1]
        who = c.speaker[group[0]["id"]]
        if who and who != last_speaker:
            rows.append({**ROW, "is_turn": True, "speaker": who, "color": c.colors[who]})
        last_speaker = who
        texts = (
            [text_block(c, group, "tgt", "col-tgt"),
             text_block(c, group, "src", "col-src")]
            if c.translated
            else [text_block(c, group, "src", "col-src")]
        )
        para_notes = [nt for s in group for nt in c.notes_by_seg.get(s["id"], [])]
        a = group[0]["start_ms"]
        rows.append({**ROW, "is_para": True, "texts": texts, "pnum": group[0]["id"] + 1,
                     "has_notes": bool(para_notes), "notes": para_notes,
                     "seek": a / 1000 if c.timed else "", "start": c.ts(a) if c.timed else "",
                     "end": c.ts(group[-1]["end_ms"]) if c.timed else "",
                     "play_title": c.t("play_from", t=c.ts(a)) if c.timed else ""})
    return rows


def render_transcript(ir: dict, enrich: dict, tr: dict, out_dir: Path, links: dict) -> str:
    c = Ctx(ir, enrich, tr, out_dir, links)
    ctx = page_context(c)
    topics, prev_end = topic_list(c), (0 if c.timed else None)
    for tp in topics:
        analysis_raw = tp["_t"].get("analysis") or []
        tp["has_analysis"] = bool(analysis_raw)
        tp["analysis"] = [{"text_html": md_inline(p)} for p in analysis_raw]
        tp["rows"] = flow_rows(c, tp["_segs"], prev_end)
        prev_end = tp["_segs"][-1]["end_ms"] if c.timed else None
    extra = ""
    if c.player:
        extra = esc(c.t("note_seek"))
        if c.player["kind"] == "youtube":
            extra += " " + esc(c.t("note_youtube", cmd="\0")).replace("\0", "<code>textcast.py serve</code>")
    mode_labels = {"src": f"{c.t('mode_src')} · {lang_name(c.src_lang)}",
                   "tgt": f"{c.t('mode_tgt')} · {lang_name(c.tgt_lang)}", "bi": c.t("mode_bi")}
    ctx.update({
        "body_class": " ".join(
            [f"mode-{c.modes[0]}"]
            + (["bi-stack"] if c.translated else ["single-lang"])
            + (["has-player"] if c.player else [])
            + ([] if c.timed else ["textonly"])
        ),
        "toc_title": c.t("toc_title"),
        "pin_toc": c.t("pin_toc"),
        "topics": topics,
        "count": c.t("count_timed" if c.timed else "count_text", topics=len(topics), n=len(c.segs)),
        "translated": c.translated,
        "mode_label": c.t("mode_label"),
        "focus_mode": c.t("focus_mode"),
        "modes": [{"mode": m, "label": c.t("mode_" + m), "hint": mode_labels[m],
                    "pressed": "true" if m == c.modes[0] else "false"}
                  for m in ("src", "tgt", "bi")],
        "bi_layout_label": c.t("bi_layout_label"),
        "bi_stack": c.t("bi_stack"),
        "bi_side": c.t("bi_side"),
        "guide_open": c.t("guide_open"),
        "guide_closed": c.t("guide_closed"),
        "guide_expand_all": c.t("guide_expand_all"),
        "guide_collapse_all": c.t("guide_collapse_all"),
        "gap_label": c.t("gap_label"),
        "timed": c.timed, "seekable": bool(c.player),
        "local_attr_html": ' data-local-media' if c.player and c.player["kind"] in ("audio", "video") else "",
        "player": bool(c.player), "player_now": c.t("player_now"), "player_close": c.t("player_close"),
        "jump_playing": c.t("jump_playing"),
        "resume_reading": c.t("resume_reading"),
        "back_sentence": c.t("back_sentence"),
        "media_error": c.t("media_error"),
        "player_paused": c.t("player_paused"),
        "player_ended": c.t("player_ended"),
        "dismiss": c.t("dismiss"),
        "data_html": data_json({
            "modes": c.modes,
            "defaultMode": c.modes[0],
            "player": c.player,
            "times": [[s["start_ms"] / 1000, s["end_ms"] / 1000] for s in c.segs] if c.timed else [],
        }),
    })
    ctx["prov_rows"] = prov_rows(c, ctx, extra)
    return render("transcript.html", ctx)


# ---------------------------------------------------------------- summary page

def render_summary(ir: dict, enrich: dict, out_dir: Path, links: dict) -> str:
    c = Ctx(ir, enrich, {}, out_dir, links)
    sm = enrich["summary"]
    ctx = page_context(c)
    tlink = links.get("transcript")
    ctx.update({
        "body_class": "mode-src summary-page",
        "sum_one": c.t("sum_one"), "sum_points": c.t("sum_points"),
        "sum_dims": c.t("sum_dims"), "sum_outline": c.t("sum_outline"),
        "one_sentence_html": md_inline(sm["one_sentence"]),
        "points": [{"text_html": md_inline(p)} for p in sm.get("key_points") or []],
        "dims": [{"title": d.get("title") or "", "paragraphs": [{"text_html": md_inline(p)} for p in d.get("paragraphs") or []]}
                 for d in sm.get("dimensions") or []],
        "topics": topic_list(c, (lambda n: f"{tlink}#topic-{n}") if tlink else None),
        "data_html": data_json({"modes": ["src"], "defaultMode": "src", "player": None, "times": []}),
    })
    ctx["prov_rows"] = prov_rows(c, ctx, esc(c.t("note_summary")))
    return render("summary.html", ctx)
