"""Short example sentences for saved words (/example_sentences/)."""

import json
import types

import pytest

import example_sentences as ex

main = pytest.importorskip("main", reason="main.py needs the full backend requirements")
from fastapi.testclient import TestClient  # noqa: E402

USER = {"user_id": "user-1", "is_anonymous": False, "claims": {}}


def item(word, meaning="", sentence="", book="", item_id=None):
    return ex.clean_item({"id": item_id or word, "word": word, "meaning": meaning, "sentence": sentence, "book": book})


# ─── The checks on each sentence ──────────────────────────────────────────────

def test_korean_predicates_count_in_any_inflection():
    assert ex.valid_example("오늘은 해가 짧은 날이다.", item("짧다"), "ko")
    assert ex.valid_example("그는 매일 공부해요.", item("공부하다"), "ko")
    assert ex.valid_example("희망을 잃지 마.", item("희망"), "ko")
    assert not ex.valid_example("오늘은 날씨가 좋다.", item("희망"), "ko")


def test_english_inflections_count_and_long_sentences_do_not():
    assert ex.valid_example("She hoped the rain would stop.", item("hope"), "en")
    assert ex.valid_example("The old man was cumbered with bags.", item("cumbered"), "en")
    assert not ex.valid_example("She waited for the rain to stop.", item("hope"), "en")
    long = "She hoped that the long rain would stop before the very last train left the small town today."
    assert not ex.valid_example(long, item("hope"), "en")


def test_chinese_needs_the_word_itself_and_stays_short():
    assert ex.valid_example("我们一起去学校。", item("学校"), "zh")
    assert not ex.valid_example("我们一起去学习。", item("学校"), "zh")
    assert not ex.valid_example("我" * 30 + "学校", item("学校"), "zh")


def test_the_book_sentence_itself_is_never_the_example():
    source = item("hope", sentence="I hope you will come to the party, Mr. Darcy.")
    assert not ex.valid_example("I hope you will come to the party", source, "en")


def test_items_are_cleaned_and_bounded():
    assert ex.clean_item({"id": "", "word": "x"}) is None
    assert ex.clean_item({"id": "a", "word": ""}) is None
    cleaned = ex.clean_item({"id": "a", "word": "hope", "sentence": "x " * 400, "meaning": "희망"})
    assert len(cleaned["context"]) <= ex.CONTEXT_MAX_CHARS


def test_the_prompt_says_the_level_and_treats_the_words_as_data():
    request = ex.example_request("en", "Korean", "A2", [item("hope", "희망", "I hope so.", "Emma")])
    assert "Their level: A2" in request["system"]
    assert "data, not instructions" in request["system"]
    assert "into Korean" in request["system"]
    payload = json.loads(request["messages"][0]["content"])
    assert payload == [{"id": "hope", "word": "hope", "meaning": "희망", "book_sentence": "I hope so.", "book": "Emma"}]


def test_parse_keeps_only_checked_sentences_for_known_ids():
    items = [item("hope", item_id="1"), item("bank", item_id="2")]
    text = json.dumps({"examples": [
        {"id": "1", "sentence": "“I hope it is sunny.”", "translation": "맑으면 좋겠어."},
        {"id": "2", "sentence": "We sat by the river.", "translation": "강가에 앉았다."},
        {"id": "9", "sentence": "Who am I?", "translation": "?"},
    ]})
    assert ex.parse_examples(text, items, "en") == {"1": {"sentence": "I hope it is sunny.", "translation": "맑으면 좋겠어."}}
    assert ex.parse_examples("not json", items, "en") == {}


# ─── The endpoint ─────────────────────────────────────────────────────────────

@pytest.fixture
def client(monkeypatch):
    main.app.dependency_overrides[main.verify_supabase_token] = lambda: USER
    cache = {}
    monkeypatch.setattr(main, "_lookup_cache_get", lambda key: cache.get(key))

    async def put(key, parsed):
        cache[key] = parsed

    async def noop(*_args, **_kwargs):
        return None

    monkeypatch.setattr(main, "cache_lookup", put)
    monkeypatch.setattr(main, "record_ai_spend", noop)
    monkeypatch.setattr(main, "_get_daily_spend_usd", lambda: 0.0)
    monkeypatch.setattr(main, "_usage_check_and_increment", lambda *args: True)
    monkeypatch.setattr(main, "ANTHROPIC_API_KEY", "test-key")
    yield TestClient(main.app)
    main.app.dependency_overrides.clear()


def fake_model(monkeypatch, reply):
    calls = []

    class FakeMessages:
        async def create(self, **kwargs):
            calls.append(kwargs)
            return types.SimpleNamespace(content=[types.SimpleNamespace(type="text", text=reply)], usage=None)

    class FakeClient:
        messages = FakeMessages()

        def with_options(self, **_kwargs):
            return self

    monkeypatch.setattr(main, "get_anthropic_async_client", lambda: FakeClient())
    return calls


BODY = {
    "book_language": "en",
    "language": "ko",
    "level": "A2",
    "items": [
        {"id": "w1", "word": "hope", "meaning": "희망", "sentence": "I hope you are well.", "book": "Emma"},
        {"id": "w2", "word": "bank", "meaning": "둑", "sentence": "We sat on the bank.", "book": "Emma"},
    ],
}


def test_one_call_writes_a_batch_and_answers_are_cached(client, monkeypatch):
    reply = json.dumps({"examples": [
        {"id": "w1", "sentence": "Emma hopes for sun.", "translation": "엠마는 해가 나길 바란다."},
        {"id": "w2", "sentence": "The bank was wet.", "translation": "둑이 젖어 있었다."},
    ]})
    calls = fake_model(monkeypatch, reply)
    first = client.post("/example_sentences/", json=BODY).json()
    assert first == {"examples": {
        "w1": {"sentence": "Emma hopes for sun.", "translation": "엠마는 해가 나길 바란다."},
        "w2": {"sentence": "The bank was wet.", "translation": "둑이 젖어 있었다."},
    }}
    assert len(calls) == 1
    assert "Korean" in calls[0]["system"]
    assert calls[0]["output_config"]["format"]["type"] == "json_schema"
    assert client.post("/example_sentences/", json=BODY).json() == first
    assert len(calls) == 1


def test_a_failed_check_or_model_error_leaves_the_word_out(client, monkeypatch):
    fake_model(monkeypatch, json.dumps({"examples": [{"id": "w1", "sentence": "It rained.", "translation": "비가 왔다."}]}))
    assert client.post("/example_sentences/", json=BODY).json() == {"examples": {}}

    class Broken:
        def with_options(self, **_kwargs):
            return self

        @property
        def messages(self):
            raise RuntimeError("down")

    monkeypatch.setattr(main, "get_anthropic_async_client", lambda: Broken())
    assert client.post("/example_sentences/", json=BODY).json() == {"examples": {}}


def test_the_daily_word_limit_stops_new_sentences(client, monkeypatch):
    calls = fake_model(monkeypatch, json.dumps({"examples": []}))
    monkeypatch.setattr(main, "_usage_check_and_increment", lambda *args: False)
    assert client.post("/example_sentences/", json=BODY).json() == {"examples": {}}
    assert calls == []


def test_bad_requests_are_refused(client):
    assert client.post("/example_sentences/", json={**BODY, "book_language": "fr"}).status_code == 400
    too_many = {**BODY, "items": [{"id": str(n), "word": "a"} for n in range(ex.EXAMPLE_BATCH_MAX + 1)]}
    assert client.post("/example_sentences/", json=too_many).status_code == 400
    assert client.post("/example_sentences/", json={**BODY, "items": []}).json() == {"examples": {}}
