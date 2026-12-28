import io
import json
import os
import sys
import time
import unittest
import urllib.error
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import briefing as b


def empty_state():
    return {"geeknews": {}, "sent": {}, "incidents": [], "calls": {}, "news": {}}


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
            "fetch_linkareer": [{"key": "la1", "title": "해커톤", "org": "", "url": "https://linkareer.com/activity/1", "ts": soon}]}
        for name, value in self.sources.items():
            patch = mock.patch.object(b, name, return_value=value)
            patch.start()
            self.addCleanup(patch.stop)

    def test_ai_result_uses_collected_links_only(self):
        answer = {"must": [{"id": "n0", "text": "확인 [여기](https://evil.example)"}],
                  "read": [{"id": "999", "text": "실리지 않은 소식"}], "vulns": [], "contests": ["c0", "c9"],
                  "incidents": [{"id": "n0", "title": "A사 유출", "body": "@everyone 설명 https://evil.example/x"}],
                  "geeknews": [{"id": "1", "title": "좋은 글", "body": "설명"}, {"id": "999", "title": "가짜", "body": ""}]}
        state = empty_state()
        with mock.patch.object(b, "ask_gemini", return_value=answer), \
                mock.patch.dict(os.environ, {"DISCORD_USER_ID": "42"}):
            messages, done = b.build(state)
        text = json.dumps(messages, ensure_ascii=False)
        self.assertNotIn("evil.example", text)
        self.assertNotIn("@everyone", text)
        self.assertNotIn("가짜", text)
        self.assertNotIn("실리지 않은 소식", text)
        self.assertIn("[확인 여기](https://example.com/n)", text)
        self.assertIn("[좋은 글](https://news.hada.io/topic?id=1)", text)
        self.assertEqual(messages[0]["allowed_mentions"], {"users": ["42"]})
        self.assertEqual(set(done["keys"]), {"cf1", "la1", "k", "gn1"})

    def test_quota_failure_still_sends_titles_and_events(self):
        with mock.patch.object(b, "ask_gemini", side_effect=b.GeminiError("무료 한도 초과")):
            messages, _ = b.build(empty_state())
        text = json.dumps(messages, ensure_ascii=False)
        self.assertIn("무료 한도 초과", text)
        self.assertIn("새 기사 1개가 있지만", text)
        self.assertIn("Round 1", text)
        self.assertIn("topic?id=1", text)


class Limits(unittest.TestCase):
    def test_gemini_falls_back_then_reports_quota(self):
        error = urllib.error.HTTPError("https://x", 429, "", {}, io.BytesIO())
        state = empty_state()
        with mock.patch.object(b, "http", side_effect=error) as call, self.assertRaisesRegex(b.GeminiError, "무료 한도"):
            b.ask_gemini("{}", state, "key")
        self.assertEqual(call.call_count, len(b.MODELS))

    def test_busy_model_is_retried_once(self):
        busy = urllib.error.HTTPError("https://x", 503, "", {}, io.BytesIO())
        ok = json.dumps({"candidates": [{"content": {"parts": [{"text": "{}"}]}}]}).encode()
        with mock.patch.object(b, "http", side_effect=[busy, ok]) as call, mock.patch.object(b.time, "sleep"):
            self.assertEqual(b.ask_gemini("{}", empty_state(), "key"), {})
        self.assertEqual(call.call_args_list[0].args[0], call.call_args_list[1].args[0])

    def test_daily_call_cap(self):
        state = empty_state()
        state["calls"][b.now().strftime("%Y-%m-%d")] = b.MAX_GEMINI_CALLS_PER_DAY
        with mock.patch.object(b, "http") as call, self.assertRaises(b.GeminiError):
            b.ask_gemini("{}", state, "key")
        call.assert_not_called()

    def test_pack_respects_discord_limit(self):
        embeds = [{"title": "t", "description": "가" * 3000} for _ in range(3)]
        self.assertEqual([len(m) for m in b.pack(embeds)], [1, 1, 1])


class Parsers(unittest.TestCase):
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
