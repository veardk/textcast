import base64
import json
import re
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent.parent / "skills" / "textcast" / "scripts"
sys.path.insert(0, str(SCRIPTS_DIR))

from tc_render import load_bundles, render_summary, render_transcript  # noqa: E402
from tc_site import place, record, render_index  # noqa: E402
from tc_sources import build_segments  # noqa: E402
from textcast import audit, bundle_media  # noqa: E402


def sample_ir(source_type="youtube", video_id="jNQXAC9IVRw"):
    return {
        "version": 1,
        "meta": {
            "source_type": source_type,
            "title": "Sample Episode",
            "uploader": "Host",
            "upload_date": "20261118",
            "source_url": "https://www.youtube.com/watch?v=jNQXAC9IVRw",
            "video_id": video_id,
            "duration_ms": 18000,
            "has_timestamps": True,
            "fetcher": "base-youtube-transcript",
            "subtitle_kind": "manual",
            "subtitle_lang": "en",
            "source_lang_guess": "en",
        },
        "cues": [
            {"i": 0, "start_ms": 1000, "end_ms": 5000, "text": "Hello world."},
            {"i": 1, "start_ms": 5000, "end_ms": 12000, "text": "Second line here."},
        ],
        "segments": [
            {"id": 0, "cues": [0, 0], "start_ms": 1000, "end_ms": 5000, "text": "Hello world."},
            {"id": 1, "cues": [1, 1], "start_ms": 5000, "end_ms": 12000, "text": "Second line here."},
        ],
    }


def sample_enrich():
    return {
        "source_lang": "en",
        "target_lang": "zh-CN",
        "title": "示例播客篇章",
        "tagline": "用于测试无卡片书刊连续流与批注修订联动。",
        "speakers": [{"from_seg": 0, "name": "主讲人"}],
        "topics": [
            {
                "from_seg": 0,
                "title": "开篇章节",
                "brief": "一句话导语。",
                "analysis": ["这是**第一章导读**解析。"],
            }
        ],
        "summary": {
            "one_sentence": "一句话核心总结。",
            "key_points": ["要点一", "要点二"],
            "dimensions": [{"title": "维度一", "paragraphs": ["深入分析段落。"]}],
        },
        "notes": [
            {
                "id": "note-1",
                "seg": 1,
                "quote": "第二句译文",
                "question": "这句话有什么背景？",
                "answer": "这里补充了**关键背景**与 `术语` 解释。",
            }
        ],
        "revisions": [
            {
                "id": "rev-1",
                "label": "润色第二句并新增批注",
                "timestamp": "2026-11-18 03:30",
                "summary": "优化译文并钉入页边批注",
                "segs": [1],
                "topics": [1],
                "notes": ["note-1"],
            }
        ],
    }


class TextcastEditorialRenderTest(unittest.TestCase):
    def test_i18n_bundles_have_matching_keys(self):
        bundles = load_bundles()
        ref = set(bundles["en"].keys())
        for loc, table in bundles.items():
            self.assertEqual(set(table.keys()), ref, f"locale {loc} key mismatch")

    def test_reading_themes_are_localized_and_inlined(self):
        themes = ("light", "snow", "sepia", "rose", "dark", "midnight")
        for locale, table in load_bundles().items():
            labels = [table["theme_" + name] for name in themes]
            self.assertEqual(len(set(labels)), 6, locale)
            self.assertTrue(all(label and "|" not in label for label in labels))
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            pages = [
                render_index(out, "zh-CN"),
                render_summary(sample_ir(), sample_enrich(), out, {}),
                render_transcript(sample_ir(), sample_enrich(), {}, out, {}),
            ]
        logo = base64.b64encode((SCRIPTS_DIR.parent / "templates/icon.png").read_bytes()).decode()
        for page in pages:
            self.assertIn(f'<link rel="icon" href="data:image/png;base64,{logo}">', page)
            self.assertIn(f'<img class="brand-icon" src="data:image/png;base64,{logo}"', page)
            self.assertIn('data-theme-labels="墨蓝|初雪|茶笺|绯樱|夜读|星河"', page)
            for name in themes:
                self.assertIn(f'[data-set-theme="{name}"]', page)

    def test_single_dom_and_editorial_features(self):
        ir = sample_ir()
        enrich = sample_enrich()
        tr = {"0": "你好，世界。", "1": "这里是第二句译文。"}
        errs, warns = audit(ir, enrich, tr, "both")
        self.assertEqual(errs, [])
        self.assertEqual(warns, [])

        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            html = render_transcript(
                ir,
                enrich,
                tr,
                out,
                {"transcript": "01-sample.html", "summary": "01-sample-summary.html", "index": "../index.html"},
            )
            # Single-DOM check: 2 segments * 2 sides = 4 .seg spans total (not 8)
            segs = re.findall(r'class="seg" id="(seg\d+-(?:tgt|src))"', html)
            self.assertEqual(segs, ["seg0-tgt", "seg1-tgt", "seg0-src", "seg1-src"])

            # Pure segment text (note superscript sits outside <span class="seg">)
            m = re.search(r'<span class="seg" id="seg1-tgt"[^>]*>(.*?)</span>', html)
            self.assertIsNotNone(m)
            self.assertEqual(m.group(1), "这里是第二句译文。")

            # Margin note & inline reference badge
            self.assertIn('data-note-target="note-1"', html)
            self.assertIn('<aside class="margin-note" id="note-1" data-textcast-revision="rev-1">', html)
            self.assertIn("<code>术语</code>", html)

            # Revisions registry script and marks
            rev_match = re.search(
                r'<script type="application/json" data-textcast-revisions>(.*?)</script>', html
            )
            self.assertIsNotNone(rev_match)
            parsed_revs = json.loads(rev_match.group(1))
            self.assertEqual(parsed_revs[0]["id"], "rev-1")
            self.assertIn('id="seg1-tgt" data-seg="1"', html)
            self.assertIn('data-textcast-revision="rev-1">这里是第二句译文。</span>', html)
            self.assertIn('<section class="topic" id="topic-1" data-textcast-revision="rev-1">', html)

            # Summary page renders cleanly without boxed cards
            sum_html = render_summary(
                ir,
                enrich,
                out,
                {"transcript": "01-sample.html", "summary": "01-sample-summary.html", "index": "../index.html"},
            )
            self.assertIn('<blockquote class="sum-lede"', sum_html)
            self.assertIn("data-textcast-revisions", sum_html)

    def test_bilingual_controls_and_escaped_cover(self):
        enrich = sample_enrich()
        enrich["title"] = "阅读与写作：<正文> & 译文"
        enrich["ui_lang"] = "de"
        links = {"transcript": "read.html", "summary": "summary.html", "index": "../index.html"}
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            page = render_transcript(sample_ir(), enrich, {"0": "你好。", "1": "再见。"}, out, links)
            summary = render_summary(sample_ir(), enrich, out, links)
        for html in (page, summary):
            self.assertIn("<title>阅读与写作：&lt;正文&gt; &amp; 译文</title>", html)
            self.assertIn("<span>阅读与写作：</span><span>&lt;正文&gt; &amp; 译文</span>", html)
            self.assertEqual(html.count(" data-aa-slot "), 1)
            self.assertNotIn('<script src=', html)
            self.assertNotIn('<link rel="stylesheet"', html)
        self.assertIn('aria-label="Lesefokus"', page)
        self.assertEqual(re.findall(r'<button [^>]*data-mode="(.*?)"', page), ["src", "tgt", "bi"])
        self.assertIn('class="mode-popover" data-textcast-action hidden', page)
        self.assertIn('"defaultMode": "tgt"', page)
        self.assertIn('class="summary-link" href="summary.html"', page)
        self.assertIn('class="back-link" href="read.html"', summary)
        self.assertNotIn('id="focus-mode"', summary)

    def test_one_contents_list_and_optional_guides(self):
        enrich = sample_enrich()
        enrich["topics"].append({"from_seg": 1, "title": "第二节", "brief": "无需展开也可读。"})
        with tempfile.TemporaryDirectory() as tmp:
            page = render_transcript(sample_ir(), enrich, {"0": "你好。", "1": "第二句。"}, Path(tmp), {})
        self.assertEqual(re.findall(r'<a [^>]*data-toc-link="(\d+)"', page), ["1", "2"])
        self.assertIn('id="pin-toc" title="固定目录"', page)
        self.assertNotIn('class="summary-link"', page)
        self.assertLess(page.index('id="tools-bar"'), page.index('<header class="hero">'))
        first, second = page.split('<section class="topic" id="topic-2">')
        self.assertLess(first.index('<details class="chapter-guide">'), first.index('一句话导语。'))
        self.assertNotIn('<details class="chapter-guide">', second)
        self.assertIn('无需展开也可读。', second)

    def test_text_only_page_has_no_media_or_translation_controls(self):
        ir = sample_ir(source_type="text")
        ir["meta"].update(has_timestamps=False, duration_ms=None, source_url=None)
        for segment in ir["segments"]:
            segment.update(start_ms=None, end_ms=None)
        enrich = sample_enrich()
        enrich.update(source_lang="zh-CN", notes=[], revisions=[])
        with tempfile.TemporaryDirectory() as tmp:
            html = render_transcript(ir, enrich, {}, Path(tmp), {})
        self.assertIn('class="pnum"', html)
        self.assertIn('id="focus-mode"', html)
        for token in ('id="mode-trigger"', 'class="mode-switch"', 'id="player-dock"', 'class="gutter"'):
            self.assertNotIn(token, html)

    def test_spotify_player_supported(self):
        ir = sample_ir(source_type="spotify", video_id="3lkhlnjlAlqT7g71NfsDoV")
        enrich = sample_enrich()
        tr = {"0": "你好。", "1": "第二句。"}
        with tempfile.TemporaryDirectory() as tmp:
            html = render_transcript(ir, enrich, tr, Path(tmp), {"transcript": "01-sp.html", "summary": None, "index": None})
            self.assertIn('"kind": "spotify"', html)
            self.assertIn('"id": "3lkhlnjlAlqT7g71NfsDoV"', html)

    def test_audit_catches_invalid_notes_and_revisions(self):
        ir = sample_ir()
        enrich = sample_enrich()
        enrich["notes"] = [{"seg": 99, "answer": ""}]
        enrich["revisions"] = [{"id": "bad id", "segs": [99], "topics": [5]}]
        errs, _ = audit(ir, enrich, {"0": "a", "1": "b"}, "transcript")
        self.assertTrue(any("note 1: seg 99" in e for e in errs))
        self.assertTrue(any("note 1: missing answer" in e for e in errs))
        self.assertTrue(any("revision 1: id" in e for e in errs))
        self.assertTrue(any("revision 1: seg 99" in e for e in errs))
        self.assertTrue(any("revision 1: topic 5" in e for e in errs))

    def test_portable_media_is_optional_and_never_overwrites(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            out = root / "book"
            out.mkdir()
            source = root / "Track #2%.mp3"
            source.write_bytes(b"first")
            ir = sample_ir("subtitle")
            ir["meta"]["media_file"] = str(source)
            tr = {"0": "你好。", "1": "第二句译文。"}
            plain = render_transcript(ir, sample_enrich(), tr, out, {})
            self.assertIn("../Track%20%232%25.mp3", plain)
            self.assertEqual(list(out.iterdir()), [])
            bundled = bundle_media(ir, out, "01-demo.html")
            self.assertEqual(bundle_media(ir, out, "01-demo.html"), bundled)
            self.assertIn('"src": "01-demo.mp3"', render_transcript(bundled, sample_enrich(), tr, out, {}))
            self.assertEqual(ir["meta"]["media_file"], str(source))
            source.write_bytes(b"other")
            with self.assertRaises(FileExistsError):
                bundle_media(ir, out, "01-demo.html")
            self.assertEqual((out / "01-demo.mp3").read_bytes(), b"first")
            with self.assertRaises(ValueError):
                bundle_media(sample_ir(), out, "01-demo.html")

    def test_listening_keeps_long_complete_phrases_seekable(self):
        cues = [{"start_ms": a, "end_ms": b, "text": line} for a, b, line in [
            (0, 7000, "Listen to the first phrase."),
            (7000, 13500, "Now the same notes"),
            (13500, 17000, "with more room between them."),
            (17000, 19500, "Nothing changed."),
            (19500, 23000, "Or did it?"),
        ]]
        segs = build_segments(cues, True)
        self.assertEqual([(s["start_ms"], s["cues"]) for s in segs],
                         [(0, [0, 0]), (7000, [1, 2]), (17000, [3, 4])])

    def test_index_links_only_to_files_that_still_exist(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            slot = place(root, "music", "demo", "Music", "")
            files = {k: slot[k] for k in ("transcript", "summary")}
            for name in files.values():
                (slot["dir"] / name).touch()
            record(slot, "demo", sample_ir(), sample_enrich(), "en", files, root, root)
            page = render_index(root, "en")
            self.assertIn('class="spine-summary" href="music/01-demo-summary.html"', page)
            self.assertIn('id="idx-clear"', page)
            self.assertIn('<select id="idx-filters" aria-label="Source" aria-controls="cat-list">', page)
            self.assertIn('<label class="idx-source" hidden>', page)
            self.assertNotIn('src="library.js"', page)
            self.assertIn("textcast_shelf:", page)
            (slot["dir"] / files["transcript"]).unlink()
            page = render_index(root, "en")
            self.assertIn('class="spine-title" href="music/01-demo-summary.html"', page)
            self.assertNotIn('href="music/01-demo.html"', page)
            self.assertNotIn('class="spine-summary"', page)
            (slot["dir"] / files["summary"]).unlink()
            self.assertNotIn('class="spine-item"', render_index(root, "en"))

    def test_note_return_target_and_local_player_states(self):
        ir = sample_ir("subtitle")
        ir["meta"]["media_file"] = str(Path("melody.mp3").resolve())
        page = render_transcript(ir, sample_enrich(), {"0": "你好。", "1": "第二句译文。"}, Path.cwd(), {})
        self.assertEqual(page.count('data-note-seg="1"'), 2)
        self.assertEqual(page.count('id="note-1"'), 1)
        self.assertIn('data-note-back data-textcast-action', page)
        self.assertIn('data-paused="已暂停"', page)
        self.assertIn('data-ended="播放完毕"', page)

    def test_editorial_index_page(self):
        ir = sample_ir()
        enrich = sample_enrich()
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            slot = place(root, "ai-engineering", "sample-episode", "AI 工程", "工程实践")
            (slot["dir"] / slot["transcript"]).write_text("<html></html>", encoding="utf-8")
            record(slot, "sample-episode", ir, enrich, "zh-CN", {"transcript": slot["transcript"], "summary": None}, root, root)
            idx_html = render_index(root, "zh-CN")
            self.assertIn('class="spine-list"', idx_html)
            self.assertIn('id="idx-search"', idx_html)
            self.assertIn("示例播客篇章", idx_html)


if __name__ == "__main__":
    unittest.main()
