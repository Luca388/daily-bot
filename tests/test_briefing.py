import io
import json
import os
import sys
import tempfile
import time
import unittest
import urllib.error
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import briefing as b


def empty_state():
    return {"geeknews": {}, "security": {}, "notices": {}, "sent": {}, "incidents": [], "calls": {}, "news": {}}


class Cards(unittest.TestCase):
    def setUp(self):
        soon = int(time.time()) + 86400
        self.sources = {
            "fetch_geeknews": {"1": {"title": "글", "url": "https://news.hada.io/topic?id=1", "text": "내용",
                                     "published": b.now().isoformat()}},
            "fetch_kev": [], "fetch_kisa": [], "fetch_old_titles": [],
            "fetch_news": [{"key": "k", "title": "A사 유출", "text": "", "url": "https://example.com/n", "note": "보도"}],
            "fetch_codeforces": [{"key": "cf1", "title": "Round 1", "url": "https://codeforces.com/contests/1", "ts": soon}],
            "fetch_atcoder": [], "fetch_ctf": [],
            "fetch_security": {"https://example.com/s": {"title": "B사 해킹", "text": "본문", "note": "매체",
                                                      "published": b.now().isoformat()}},
            "add_bodies": [], "add_details": [], "fetch_wevity": [],
            "fetch_linkareer": [{"key": "la1", "title": "해커톤", "org": "", "url": "https://linkareer.com/activity/1", "ts": soon}]}
        for name, value in self.sources.items():
            patch = mock.patch.object(b, name, return_value=value)
            patch.start()
            self.addCleanup(patch.stop)

    def test_ai_result_uses_collected_links_only(self):
        geek = {"geeknews": [{"id": "1", "title": "좋은 글", "body": "설명"}, {"id": "999", "title": "가짜", "body": ""}],
                "read": [{"id": "999", "text": "실리지 않은 소식"}]}
        security = {"must": [{"id": "s0", "text": "확인 [여기](https://evil.example)"}], "vulns": [],
                    "incidents": [{"id": "s0", "title": "B사 유출", "body": "@everyone 설명 https://evil.example/x"}]}
        contests = {"contests": [{"id": "c0", "title": "해커톤", "body": "누구나", "deadline": ""}, {"id": "c9"}]}
        with mock.patch.object(b, "ask_gemini", side_effect=[security, geek, contests]), \
                mock.patch.dict(os.environ, {"DISCORD_USER_ID": "42"}):
            messages, done = b.build(empty_state())
        text = json.dumps(messages, ensure_ascii=False)
        self.assertNotIn("evil.example", text)
        self.assertNotIn("@everyone", text)
        self.assertNotIn("가짜", text)
        self.assertNotIn("실리지 않은 소식", text)
        self.assertIn("[확인 여기](https://example.com/s)", text)
        self.assertIn("[좋은 글](https://news.hada.io/topic?id=1)", text)
        self.assertEqual(messages[0]["allowed_mentions"], {"users": ["42"]})
        self.assertEqual(set(done["keys"]), {"cf1", "la1", "https://example.com/s", "gn1"})

    def test_quota_failure_still_sends_titles_and_events(self):
        with mock.patch.object(b, "ask_gemini", side_effect=b.GeminiError("무료 한도 초과")):
            messages, _ = b.build(empty_state())
        text = json.dumps(messages, ensure_ascii=False)
        self.assertIn("무료 한도 초과", text)
        self.assertIn("B사 해킹", text)
        self.assertIn("Round 1", text)
        self.assertIn("topic?id=1", text)


def failure(code):
    return urllib.error.HTTPError("https://x", code, "", {}, io.BytesIO())


OK = json.dumps({"candidates": [{"content": {"parts": [{"text": "{}"}]}}]}).encode()


class Limits(unittest.TestCase):
    def ask(self, state, skip):
        return b.ask_gemini("", {}, {}, state, "key", skip)

    def test_quota_is_reported_and_models_are_skipped_next_time(self):
        state, skip = empty_state(), set()
        with mock.patch.object(b, "http", side_effect=lambda *a: (_ for _ in ()).throw(failure(429))) as call:
            with self.assertRaisesRegex(b.GeminiError, "무료 한도"):
                self.ask(state, skip)
            with self.assertRaises(b.GeminiError):
                self.ask(state, skip)
        self.assertEqual(call.call_count, len(b.MODELS))

    def test_busy_model_is_retried_once(self):
        with mock.patch.object(b, "http", side_effect=[failure(503), OK]) as call, mock.patch.object(b.time, "sleep"):
            self.assertEqual(self.ask(empty_state(), set()), {})
        self.assertEqual(call.call_args_list[0].args[0], call.call_args_list[1].args[0])

    def test_env_file_does_not_override_environment(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.dict(os.environ, {"BRIEF_A": "keep"}):
            path = os.path.join(d, ".env")
            with open(path, "w", encoding="utf-8") as f:
                f.write("# 메모=1\nBRIEF_A=x\nBRIEF_B='a=b'\n")
            b.load_env(path)
            self.assertEqual((os.environ["BRIEF_A"], os.environ["BRIEF_B"]), ("keep", "a=b"))

    def test_log_keeps_only_the_end(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(b, "LOG_PATH", os.path.join(d, "log")):
            with open(b.LOG_PATH, "w") as f:
                f.write("a" * 90 + "z" * 20)
            b.trim_log(limit=100)
            with open(b.LOG_PATH) as f:
                self.assertEqual(f.read(), "a" * 30 + "z" * 20)

    def test_late_run_still_sends_once_a_day(self):
        at = lambda h: b.datetime(2026, 12, 29, h, 5, tzinfo=b.KST)
        self.assertFalse(b.is_due({}, at(8)))
        self.assertTrue(b.is_due({"last_brief": None}, at(9)))
        self.assertTrue(b.is_due({"last_brief": "2026-12-28T20:24:00+09:00"}, at(20)))
        self.assertFalse(b.is_due({"last_brief": "2026-12-29T09:00:00+09:00"}, at(12)))

    def test_daily_call_cap(self):
        state = empty_state()
        state["calls"][b.now().strftime("%Y-%m-%d")] = b.MAX_GEMINI_CALLS_PER_DAY
        with mock.patch.object(b, "http") as call, self.assertRaises(b.GeminiError):
            self.ask(state, set())
        call.assert_not_called()

    def test_deadline_time_must_be_written_in_the_notice(self):
        day_end = 1799074799  # 2027-01-04 23:59:59 KST
        item = {"ts": day_end, "text": "참가 마감일 2027.01.04(월) 10:00"}
        self.assertEqual(b.deadline(item, {"deadline": "2027-01-04 10:00"}), (1799024400, True))
        self.assertEqual(b.deadline(item, {"deadline": "2027-01-04 18:00"}), (day_end, False))
        self.assertEqual(b.deadline(item, {"deadline": ""}), (day_end, False))

    def test_pack_respects_discord_limit(self):
        embeds = [{"title": "t", "description": "가" * 3000} for _ in range(3)]
        self.assertEqual([len(m) for m in b.pack(embeds)], [1, 1, 1])


class Parsers(unittest.TestCase):
    def test_wevity_keeps_open_contests_only(self):
        row = '<div class="tit"><a href="?ix=%s">%s <span>SPECIAL</span></a></div><div class="day">\n %s <span>x</span></div>'
        items = b.parse_wevity(row % ("1", "해커톤", "D-3") + row % ("2", "끝난 대회", "D+3"))
        self.assertEqual([(i["key"], i["title"]) for i in items], [("we1", "해커톤")])

    def test_article(self):
        page = '<article itemprop="articleBody"><p>첫 줄</p><script>x</script>둘째</article>메뉴'
        self.assertEqual(b.parse_article(page), "첫 줄 둘째")

    def test_kisa(self):
        page = '<a href="?nttId=7"> 공지 &amp; 안내 </a></td><td class="date">2026-12-24</td>'
        self.assertEqual(b.parse_kisa(page), [{"id": "7", "title": "공지 & 안내", "date": "2026-12-24"}])

    def test_atcoder(self):
        page = ('<div id="contest-table-upcoming"><time class=\'fixtime fixtime-full\'>2027-01-02 21:00:00+0900</time>'
                '<a href="/contests/abc491">ABC 491</a><div id="contest-table-recent">')
        item = b.parse_atcoder(page)[0]
        self.assertEqual((item["title"], item["ts"]), ("ABC 491", 1798891200))


if __name__ == "__main__":
    unittest.main()
