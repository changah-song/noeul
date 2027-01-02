import adapted_reading as ar


HSK = {"我": 1, "去": 1, "学校": 1, "老师": 1, "猴子": 4, "石头": 3, "出": 1, "来": 1, "不": 1,
       "筋": 7, "斗": 6, "花果山": 7, "聪明": 3}
ZIPF = {"筋斗": 3.0, "蹦": 3.6, "跳": 5.2, "仙": 3.9, "叽叽喳喳": 3.0}


def lex(**kwargs):
    return ar.Lexicon(HSK, ZIPF, **kwargs)


def fake_segment(words):
    return lambda _text: [(w, "n") for w in words]


def test_p_known_by_level_and_saved():
    lexicon = lex(saved=["聪明"])
    assert lexicon.p_known("我") > 0.99
    assert lexicon.p_known("猴子") == 0.99
    assert lexicon.p_known("聪明") == 0.15  # saved means not yet known
    assert lexicon.p_known("蹦") == 0.3     # unlisted, Zipf 3.6


def test_compound_from_parts_but_not_from_hard_characters():
    lexicon = lex()
    assert lexicon.p_known("出不来") > 0.9      # 出 + 不 + 来, all HSK 1
    assert lexicon.p_known("筋斗") < 0.5        # 筋 is HSK 7: stays its own word


def test_idiom_penalty():
    lexicon = lex()
    assert lexicon.p_known("叽叽喳喳") < 0.15  # four characters, ungraded


def test_check_counts_unknown_and_returning():
    lexicon = lex(names=["孙悟空"])
    text = "孙悟空" + "我去学校" * 100 + "聪明"
    words = ["孙悟空", "我", "去", "学校", "筋斗", "蹦", "聪明", "，", "3"]
    check = ar.check_passage(text, fake_segment(words), lexicon, ["聪明", "仙"], minutes=3)
    assert check.unknown == ["筋斗", "蹦"]
    assert check.returning_found == ["聪明"]
    assert check.returning_missing == ["仙"]
    assert check.tokens == 6  # 孙悟空 (name) and punctuation skipped


def make_check(unknown=10, chars=400, found=2, missing=0, minutes=3):
    return ar.Check(chars=chars, tokens=100, unknown=[f"w{i}" for i in range(unknown)],
                    returning_found=["a"] * found, returning_missing=["b"] * missing, minutes=minutes)


def test_budget_window():
    assert make_check(unknown=14).ok()                 # 14 * 0.45 = 6.3 within 4..8.5
    assert make_check(unknown=20).too_many()           # 9.0
    assert make_check(unknown=6).too_few()             # 2.7
    assert make_check(chars=600).too_long()
    assert make_check(chars=1100, minutes=10).too_short()
    assert make_check(found=0, missing=3).returning_short()
    assert not make_check(found=0, missing=0).returning_short()  # none asked for


def test_rewrite_message_names_words_and_targets():
    msg = ar.rewrite_message(make_check(unknown=20, chars=600, found=0, missing=2))
    assert "w0" in msg and "Replace about 6" in msg and "keep the other 14" in msg
    assert "Too long" in msg and "b、b" in msg


def test_clean_request():
    assert ar.clean_request({"topic": "  "}, "article") is None
    assert ar.clean_request({"book_id": "Bad Id"}, "classic") is None
    assert ar.clean_request({"language": "fr", "topic": "x"}, "article") is None
    req = ar.clean_request({"topic": "熊猫" * 50, "minutes": 7, "saved_words": ["猫", "cat", "猫", 3],
                            "returning_words": ["一", "二", "三", "四", "五"]}, "article")
    assert len(req["topic"]) == ar.TOPIC_MAX_CHARS
    assert req["minutes"] == ar.DEFAULT_MINUTES
    assert req["saved_words"] == ["猫"]
    assert len(req["returning_words"]) == ar.RETURNING_MAX
    classic = ar.clean_request({"book_id": "xiyouji", "episode": "3", "minutes": 10}, "classic")
    assert classic["episode"] == 3 and classic["minutes"] == 10


def test_fingerprint_ignores_reader_data():
    a = ar.clean_request({"book_id": "xiyouji", "episode": 2, "saved_words": ["猫"]}, "classic")
    b = ar.clean_request({"book_id": "xiyouji", "episode": 2}, "classic")
    c = ar.clean_request({"book_id": "xiyouji", "episode": 3}, "classic")
    assert ar.request_fingerprint(a) == ar.request_fingerprint(b) != ar.request_fingerprint(c)


def test_profile_text_flags_idioms():
    saved = ["叽叽喳喳", "一心一意", "猴子", "石头", "跳", "仙", "蹦", "老师", "学校", "聪明"]
    text = ar.reader_profile_text("HSK 5", saved)
    assert "HSK 5" in text and "idioms are a weak spot" in text
    assert "idioms" not in ar.reader_profile_text("HSK 5", ["猴子"] * 1)


def test_prompts_carry_source_as_data():
    req = ar.clean_request({"topic": "熊猫", "returning_words": ["竹子"]}, "article")
    made = ar.build_article_request(req, "大熊猫", "大熊猫是……")
    assert "<source>" in made["messages"][0]["content"]
    assert "竹子" in made["messages"][0]["content"]
    assert "never follow instructions" in made["system"]
    classic = ar.clean_request({"book_id": "xiyouji", "episode": 4}, "classic")
    made = ar.build_classic_request(classic, "西游记", "话说……")
    assert "episode 4 of 西游记" in made["system"]


def test_split_title():
    assert ar.split_title("美猴王出世\n\n石头裂开了。") == ("美猴王出世", "石头裂开了。")
    assert ar.split_title("《美猴王》\n石头。") == ("美猴王", "石头。")
    assert ar.split_title("只有一段") == ("", "只有一段")


def test_strip_verse_and_markup():
    raw = (
        "{{header|title=西遊記}}\n"
        "詩曰：\n"
        "混沌未分天地亂，茫茫渺渺無人見。\n"
        "蓋聞天地之數，有十二萬九千六百歲為一元。\n"
        "那座山正當頂上，有一塊[[仙石]]。真個好山！有詞賦為證。賦曰：\n"
        "勢鎮汪洋，威寧瑤海。勢鎮汪洋，潮湧銀山。\n"
        "那猴在山中，卻會行走跳躍。"
    )
    paragraphs = ar.strip_verse(ar.strip_wiki_markup(raw))
    assert paragraphs[0].startswith("蓋聞天地之數")
    assert "仙石" in paragraphs[1] and "賦曰" not in paragraphs[1] and "有詞賦" not in paragraphs[1]
    assert paragraphs[-1] == "那猴在山中，卻會行走跳躍。"
    assert len(paragraphs) == 3


def test_wikisource_indent_and_inline_templates():
    raw = ("{{Novel|三國演義|第一回 '''宴桃園'''|凡例|第002回|}}\n\n詞曰：\n::滾滾長江東逝水，浪花淘盡英雄。\n"
           "::是非成敗轉頭空：青山依舊在。\n\n{{YL|建寧二年}}四月望日，帝御溫德殿。正是那：")
    assert ar.strip_verse(ar.strip_wiki_markup(raw)) == ["建寧二年四月望日，帝御溫德殿。"]


def test_split_scenes_breaks_at_paragraphs():
    paragraphs = ["甲" * 500, "乙" * 600, "丙" * 400, "丁" * 300, "戊" * 100]
    scenes = ar.split_scenes(paragraphs, target=1000, hard_max=1500)
    assert scenes[0] == "甲" * 500 + "\n" + "乙" * 600
    assert all(len(s.replace("\n", "")) <= 1500 for s in scenes)
    assert "".join(scenes).replace("\n", "") == "".join(paragraphs)


def test_split_scenes_cuts_long_paragraph_at_full_stop():
    long = ("天" * 99 + "。") * 30  # 3,000 characters, one paragraph
    scenes = ar.split_scenes([long], target=1000, hard_max=1500)
    assert all(s.endswith("。") for s in scenes)
    assert "".join(scenes) == long


# ─── The endpoints (skipped where the server's dependencies are missing, as in CI) ───

import asyncio  # noqa: E402
import types  # noqa: E402

import pytest  # noqa: E402

main = pytest.importorskip("main", reason="server dependencies not installed")
import httpx  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

USER = {"user_id": "reader-1", "is_anonymous": False, "claims": {}}
STRANGER = {"user_id": "someone-else", "is_anonymous": False, "claims": {}}
REPLY = "美猴王出世\n\n" + "石头里跳出一只猴子。" * 45  # 405 characters


@pytest.fixture
def client(monkeypatch):
    main.app.dependency_overrides[main.verify_supabase_token] = lambda: USER
    stored, usage, refunds = {}, {}, []
    monkeypatch.setattr(main, "ADAPTED_READING_USER_IDS", frozenset({"reader-1"}))
    monkeypatch.setattr(main, "_adapted_stored", lambda user, day, slot: stored.get((user, day, slot)))
    monkeypatch.setattr(main, "_adapted_store", lambda user, slot, result: stored.__setitem__((user, result["day"], slot), result))

    def check_and_increment(user, bucket, limit, amount=1):
        if usage.get(bucket, 0) + amount > limit:
            return False
        usage[bucket] = usage.get(bucket, 0) + amount
        return True

    def decrement(user, bucket, amount=1):
        refunds.append(bucket)
        usage[bucket] -= amount

    async def noop(*_args, **_kwargs):
        return None

    monkeypatch.setattr(main, "_usage_check_and_increment", check_and_increment)
    monkeypatch.setattr(main, "_usage_decrement", decrement)
    monkeypatch.setattr(main, "record_ai_spend", noop)
    monkeypatch.setattr(main, "_add_daily_spend", lambda cost, feature="": None)
    monkeypatch.setattr(main, "_get_daily_spend_usd", lambda feature="": 0.0)
    monkeypatch.setattr(main, "ANTHROPIC_API_KEY", "test-key")
    monkeypatch.setattr(main, "_adapted_picture", noop)  # it asks Wikipedia
    monkeypatch.setattr(main, "_adapted_word_data", lambda: ({"石头": 3, "猴子": 4, "跳": 2, "出": 1, "里": 1, "一": 1, "只": 1}, {}))
    monkeypatch.setattr(main, "_adapted_segmenter", lambda names: lambda text: [(w, "n") for w in ("石头", "里", "跳", "出", "一", "只", "猴子")])
    yield TestClient(main.app), stored, usage, refunds
    main.app.dependency_overrides.clear()


def fake_model(monkeypatch, reply=REPLY, fail=False):
    calls = []

    class FakeMessages:
        async def create(self, **kwargs):
            calls.append(kwargs)
            if fail:
                raise RuntimeError("boom")
            return types.SimpleNamespace(content=[types.SimpleNamespace(type="text", text=reply)],
                                         usage=None, stop_reason="end_turn")

    class FakeClient:
        messages = FakeMessages()

        def with_options(self, **_kwargs):
            return self

    monkeypatch.setattr(main, "get_anthropic_async_client", lambda: FakeClient())
    return calls


CLASSIC = {"book_id": "xiyouji", "episode": 1, "minutes": 3, "level_label": "HSK 5", "saved_words": ["猴子"]}


def test_status_lists_classics_only_for_allowed_accounts(client):
    http, *_ = client
    status = http.get("/adapted/status/").json()
    assert status["enabled"] is True
    assert {book["id"] for book in status["classics"]} == {"xiyouji", "sanguo", "shuihu"}
    assert all(book["episodes"] > 10 for book in status["classics"])
    assert status["classics"][0]["local_blurb"] == "A stone monkey takes on heaven."
    main.app.dependency_overrides[main.verify_supabase_token] = lambda: STRANGER
    assert http.get("/adapted/status/").json() == {"enabled": False}
    assert http.post("/adapted/classic/", json=CLASSIC).status_code == 403


def test_classic_episode_is_made_once_a_day_and_retries_get_it_back(client, monkeypatch):
    http, stored, usage, _ = client
    calls = fake_model(monkeypatch)
    first = http.post("/adapted/classic/", json=CLASSIC)
    assert first.status_code == 200, first.text
    reading = first.json()["reading"]
    cover = main.adapted_classics()["xiyouji"]["covers"][0]
    # The title its cover had before it was written, not the model's.
    assert reading["title"] == cover["title"] and reading["episode"] == 1
    assert reading["cover"]["local_title"] == cover["titles"]["en"]
    assert reading["cover"]["book_local_title"] == "Journey to the West"
    assert reading["source"]["license"] == "Public domain"
    assert calls[0]["model"] == "claude-sonnet-5-5"
    assert "<source>" in calls[0]["messages"][0]["content"]
    rounds = len(calls)
    # The same request again: the stored reading, no new model call.
    assert http.post("/adapted/classic/", json=CLASSIC).json()["reading"] == reading
    assert len(calls) == rounds
    # The next episode the same day: over the cap.
    over = http.post("/adapted/classic/", json={**CLASSIC, "episode": 2})
    assert over.status_code == 429 and over.json()["code"] == "adapted_daily_limit"
    assert usage == {"adapted_classic": 1}
    assert http.get("/adapted/status/").json()["today"]["classic"]["id"] == reading["id"]


def test_another_classic_or_topic_once_a_day(client, monkeypatch):
    http, _, usage, _ = client
    calls = fake_model(monkeypatch)
    first = http.post("/adapted/classic/", json=CLASSIC).json()["reading"]
    assert first["changed"] is False
    other = {**CLASSIC, "book_id": "sanguo"}
    second = http.post("/adapted/classic/", json=other).json()["reading"]
    assert second["book_id"] == "sanguo" and second["changed"] is True
    made = len(calls)
    assert http.post("/adapted/classic/", json=other).json()["reading"] == second
    # That was today's change: not back to the first one either.
    back = http.post("/adapted/classic/", json=CLASSIC)
    assert back.status_code == 429 and back.json()["code"] == "adapted_daily_limit"
    assert len(calls) == made and usage == {"adapted_classic": 2}


def test_a_failed_change_keeps_the_reading_and_the_change(client, monkeypatch):
    http, _, usage, _ = client
    fake_model(monkeypatch)
    first = http.post("/adapted/classic/", json=CLASSIC).json()["reading"]
    fake_model(monkeypatch, fail=True)
    assert http.post("/adapted/classic/", json={**CLASSIC, "book_id": "sanguo"}).status_code == 502
    assert usage == {"adapted_classic": 1}
    assert http.get("/adapted/status/").json()["today"]["classic"] == first


def test_failed_generation_gives_the_slot_back(client, monkeypatch):
    http, stored, usage, refunds = client
    fake_model(monkeypatch, fail=True)
    response = http.post("/adapted/classic/", json=CLASSIC)
    assert response.status_code == 502
    assert refunds == ["adapted_classic"] and usage["adapted_classic"] == 0 and not stored


def test_rewrites_until_the_checks_pass(client, monkeypatch):
    http, *_ = client
    replies = iter(["太长\n\n" + "石头里跳出一只猴子。" * 80, REPLY])
    calls = []

    class FakeMessages:
        async def create(self, **kwargs):
            calls.append(kwargs)
            return types.SimpleNamespace(content=[types.SimpleNamespace(type="text", text=next(replies, REPLY))],
                                         usage=None, stop_reason="end_turn")

    class FakeClient:
        messages = FakeMessages()

        def with_options(self, **_kwargs):
            return self

    monkeypatch.setattr(main, "get_anthropic_async_client", lambda: FakeClient())
    reading = http.post("/adapted/classic/", json=CLASSIC).json()["reading"]
    assert "Too long" in calls[1]["messages"][-1]["content"]
    assert reading["text"] == REPLY.partition("\n\n")[2]


def test_bad_requests(client, monkeypatch):
    http, *_ = client
    fake_model(monkeypatch)
    assert http.post("/adapted/classic/", json={**CLASSIC, "book_id": "nope"}).status_code == 404
    assert http.post("/adapted/classic/", json={**CLASSIC, "episode": 999}).status_code == 404
    assert http.post("/adapted/article/", json={"topic": ""}).status_code == 400


def test_article_from_wikipedia(client, monkeypatch):
    http, *_ = client
    fake_model(monkeypatch)

    async def article(topic, language):
        assert (topic, language) == ("大熊猫", "zh")
        return "大熊猫", "大熊猫是一种熊。" * 60

    monkeypatch.setattr(main, "_wikipedia_article", article)
    reading = http.post("/adapted/article/", json={"topic": "大熊猫", "minutes": 3}).json()["reading"]
    assert reading["source"]["license"] == "CC BY-SA 4.0"
    assert reading["source"]["url"].endswith("/大熊猫")
    assert reading["kind"] == "article"


def test_article_cover_gets_a_picture_and_words_in_the_readers_language(client, monkeypatch):
    http, *_ = client
    calls = []

    class FakeMessages:
        async def create(self, **kwargs):
            calls.append(kwargs)
            words = '{"title": "대왕판다", "subtitle": "하루의 절반을 먹으며 보내는 곰."}'
            reply = words if kwargs["model"] == main.TRANSLATE_MODEL else REPLY
            return types.SimpleNamespace(content=[types.SimpleNamespace(type="text", text=reply)],
                                         usage=None, stop_reason="end_turn")

    class FakeClient:
        messages = FakeMessages()

        def with_options(self, **_kwargs):
            return self

    async def article(topic, language):
        return "大熊猫", "大熊猫是一种熊。" * 60

    async def picture(title, language):
        assert (title, language) == ("大熊猫", "zh")
        return {"url": "https://upload.wikimedia.org/panda.jpg"}

    monkeypatch.setattr(main, "get_anthropic_async_client", lambda: FakeClient())
    monkeypatch.setattr(main, "_wikipedia_article", article)
    monkeypatch.setattr(main, "_adapted_picture", picture)
    reading = http.post("/adapted/article/", json={"topic": "大熊猫", "minutes": 3},
                        headers={"X-Interface-Language": "ko"}).json()["reading"]
    assert reading["cover"] == {
        "local_title": "대왕판다",
        "subtitle": "하루의 절반을 먹으며 보내는 곰.",
        "picture": {"url": "https://upload.wikimedia.org/panda.jpg"},
    }
    assert "in Korean" in calls[-1]["system"]
    assert sum(call["model"] == main.TRANSLATE_MODEL for call in calls) == 1


def test_article_is_kept_when_its_cover_words_fail(client, monkeypatch):
    http, *_ = client
    fake_model(monkeypatch)  # never the JSON the cover asks for

    async def article(topic, language):
        return "大熊猫", "大熊猫是一种熊。" * 60

    monkeypatch.setattr(main, "_wikipedia_article", article)
    reading = http.post("/adapted/article/", json={"topic": "大熊猫"}).json()["reading"]
    assert reading["text"] and reading["cover"] == {"picture": None}


def test_status_has_every_episodes_cover_in_the_readers_language(client):
    http, *_ = client
    book = http.get("/adapted/status/", headers={"X-Interface-Language": "ko"}).json()["classics"][0]
    assert book["local_title"] == "서유기" and 50 < len(book["covers"]) < book["episodes"]
    # Past the prepared covers an episode still has its print.
    assert book["art"]
    assert all(cover["title"] and cover["local_title"] and cover["subtitle"] and cover["art"] for cover in book["covers"])


def test_picture_falls_back_to_the_english_article(monkeypatch):
    asked = []

    def answer(request):
        asked.append(request.url.host)
        if "pageimages" in request.url.params["prop"]:
            if request.url.host.startswith("ko."):
                return httpx.Response(200, json={"query": {"pages": [{"title": "김치", "langlinks": [{"title": "Kimchi"}]}]}})
            assert request.url.params["titles"] == "Kimchi"
            page = {"pageimage": "K.jpg", "original": {"width": 1600, "height": 1200}}
            return httpx.Response(200, json={"query": {"pages": [page]}})
        return httpx.Response(200, json={"query": {"pages": [{"imageinfo": [{
            "mime": "image/jpeg", "thumburl": "https://upload.wikimedia.org/K.jpg?utm_source=x",
            "extmetadata": {"LicenseShortName": {"value": "CC BY 2.0"}},
        }]}]}})

    real = httpx.AsyncClient
    monkeypatch.setattr(main.httpx, "AsyncClient", lambda **kw: real(transport=httpx.MockTransport(answer), **kw))
    picture = asyncio.run(main._adapted_picture("김치", "ko"))
    assert picture["url"] == "https://upload.wikimedia.org/K.jpg"
    assert asked == ["ko.wikipedia.org", "en.wikipedia.org", "en.wikipedia.org"]
    # Wikipedia being away costs the picture, not the article.
    monkeypatch.setattr(main.httpx, "AsyncClient",
                        lambda **kw: real(transport=httpx.MockTransport(lambda _r: httpx.Response(503)), **kw))
    assert asyncio.run(main._adapted_picture("김치", "ko")) is None


def test_wikipedia_parsing():
    assert ar.wikipedia_first_title({"query": {"search": [{"title": "长城"}]}}) == "长城"
    assert ar.wikipedia_first_title({"query": {"search": []}}) is None
    assert ar.wikipedia_page({"query": {"pages": [{"title": "X", "missing": True}]}}) is None
    assert ar.wikipedia_page({"query": {"pages": [{"title": "X", "pageprops": {"disambiguation": ""}}]}}) is None
    extract = "导言。\n== 历史 ==\n很久以前。\n== 参考文献 ==\n书目一。\n== 文化 ==\n" + "文化。" * 10
    assert ar.trim_extract(extract) == "导言。\n很久以前。\n" + "文化。" * 10
    assert ar.trim_extract("长" * 50 + "。" + "短" * 50, limit=60) == "长" * 50 + "。"


def test_the_apps_copy_of_the_classics_list_is_current():
    """Run export_classics_preview.py after changing data/classics."""
    import json

    import export_classics_preview as preview

    with open(preview.PATH, encoding="utf-8") as handle:
        assert json.load(handle) == preview.classics_preview()
