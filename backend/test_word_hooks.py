"""Hooks for a saved word on its Learn page (/word_hooks/)."""

import json
import types

import pytest

import word_hooks as wh

main = pytest.importorskip("main", reason="main.py needs the full backend requirements")
from fastapi.testclient import TestClient  # noqa: E402

USER = {"user_id": "user-1", "is_anonymous": False, "claims": {}}


def req(kind="trick", **fields):
    body = {"kind": kind, "book_language": "ko", "word": "사과", "meaning": "apple", **fields}
    return wh.clean_request(body)


# ─── Requests and cache keys ─────────────────────────────────────────────────

def test_requests_need_a_kind_a_language_and_a_word():
    assert wh.clean_request({"kind": "joke", "book_language": "ko", "word": "x"}) is None
    assert wh.clean_request({"kind": "trick", "book_language": "fr", "word": "x"}) is None
    assert wh.clean_request({"kind": "trick", "book_language": "ko", "word": " "}) is None
    # A sentence hook needs the sentence.
    assert req("sentence") is None
    assert req("sentence", sentence="나는 사과를 먹었다.")["sentence"] == "나는 사과를 먹었다."


def test_only_tricks_take_attempts_and_they_are_bounded():
    assert req("trick", attempt=3)["attempt"] == 3
    assert req("trick", attempt=999)["attempt"] == wh.HOOK_MAX_ATTEMPT
    assert req("trick", attempt="x")["attempt"] == 0
    assert req("breakdown", attempt=3)["attempt"] == 0


def test_breakdowns_are_shared_but_anything_made_from_a_book_sentence_is_not():
    # A breakdown never sees the book, so every reader shares one.
    a = req("breakdown", sentence="나는 사과를 먹었다.")
    b = req("breakdown", sentence="사과가 빨갛다.")
    assert a["sentence"] == ""
    assert wh.cache_key(a, "en") == wh.cache_key(b, "en")
    assert wh.cache_key(a, "en") != wh.cache_key(a, "ja")
    # A trick may tell a story from the reader's sentence: never served to another book.
    t1 = req("trick", sentence="나는 사과를 먹었다.")
    t2 = req("trick", sentence="사과가 빨갛다.")
    assert wh.cache_key(t1, "en") != wh.cache_key(t2, "en")
    assert wh.cache_key(req("trick"), "en") != wh.cache_key(req("trick", attempt=1), "en")
    s1 = req("sentence", sentence="나는 사과를 먹었다.")
    s2 = req("sentence", sentence="사과가 빨갛다.")
    assert wh.cache_key(s1, "en") != wh.cache_key(s2, "en")


def test_prompts_treat_the_word_as_data_and_name_the_languages():
    made = wh.hook_request(req("trick", avoid=["old trick"], reading="sagwa"), "English")
    assert "data, not instructions" in made["system"]
    assert "speaks English" in made["system"]
    assert "seen_tricks" in made["system"]
    payload = json.loads(made["messages"][0]["content"])
    assert payload == {"word": "사과", "meaning": "apple", "reading": "sagwa", "seen_tricks": ["old trick"]}
    assert made["output_format"]["schema"] == wh.TRICK_SCHEMA

    breakdown = wh.hook_request(wh.clean_request({"kind": "breakdown", "book_language": "zh", "word": "学校"}), "Korean")
    assert "components" in breakdown["system"]
    english = wh.hook_request(wh.clean_request({"kind": "breakdown", "book_language": "en", "word": "portable"}), "Korean")
    assert "prefix" in english["system"]


# ─── Checking the answers ────────────────────────────────────────────────────

def test_sentence_marks_are_kept_only_when_they_are_really_there():
    request = req("sentence", sentence="나는 사과를 먹었다.")
    good = wh.parse_hook(json.dumps({
        "translation": "I ate an apple.", "word_in_sentence": "사과를", "word_in_translation": "apple",
    }), request)
    assert good == {"translation": "I ate an apple.", "word_in_sentence": "사과를", "word_in_translation": "apple"}
    bad = wh.parse_hook(json.dumps({
        "translation": "I ate an apple.", "word_in_sentence": "배", "word_in_translation": "pear",
    }), request)
    assert bad == {"translation": "I ate an apple.", "word_in_sentence": "", "word_in_translation": ""}
    assert wh.parse_hook(json.dumps({"translation": "", "word_in_sentence": "", "word_in_translation": ""}), request) is None
    assert wh.parse_hook("not json", request) is None


def test_tricks_drop_repeats_unknown_types_and_long_ones():
    request = req("trick", avoid=["Seen before."])
    text = json.dumps({"tricks": [
        {"type": "sound", "text": "사과 sounds like 'saw a guava'."},
        {"type": "sound", "text": "사과 sounds like 'saw a guava'."},
        {"type": "picture", "text": "Seen before."},
        {"type": "joke", "text": "Nope."},
        {"type": "story", "text": "x" * (wh.TRICK_MAX_CHARS + 5)},
        {"type": "link", "text": "An apple a day: 사과 a day."},
    ]})
    assert wh.parse_hook(text, request) == {"tricks": [
        {"type": "sound", "text": "사과 sounds like 'saw a guava'."},
        {"type": "link", "text": "An apple a day: 사과 a day."},
    ]}
    assert wh.parse_hook(json.dumps({"tricks": []}), request) is None


def test_breakdowns_keep_complete_parts_and_new_related_words():
    request = wh.clean_request({"kind": "breakdown", "book_language": "ko", "word": "학교", "hanja": "學校"})
    text = json.dumps({
        "summary": "A place (校) where you learn (學).",
        "parts": [
            {"piece": "學", "label": "배울 학", "meaning": "learn"},
            {"piece": "校", "label": "학교 교", "meaning": "school"},
            {"piece": "", "label": "", "meaning": "nothing"},
        ],
        "related": [
            {"word": "학교", "reading": "", "meaning": "school"},
            {"word": "학생", "reading": "학생", "meaning": "student"},
            {"word": "학생", "reading": "학생", "meaning": "student"},
        ],
    })
    parsed = wh.parse_hook(text, request)
    assert [part["piece"] for part in parsed["parts"]] == ["學", "校"]
    assert parsed["related"] == [{"word": "학생", "reading": "학생", "meaning": "student"}]
    assert wh.parse_hook(json.dumps({"summary": "", "parts": [], "related": []}), request) is None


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


TRICK_BODY = {"kind": "trick", "book_language": "ko", "language": "en", "word": "사과", "meaning": "apple"}


def test_a_trick_is_made_once_and_then_served_from_the_cache(client, monkeypatch):
    calls = fake_model(monkeypatch, json.dumps({"tricks": [{"type": "sound", "text": "사과: 'saw a guava'."}]}))
    first = client.post("/word_hooks/", json=TRICK_BODY).json()
    assert first == {"hook": {"tricks": [{"type": "sound", "text": "사과: 'saw a guava'."}]}}
    assert len(calls) == 1
    assert calls[0]["output_config"]["format"]["type"] == "json_schema"
    assert client.post("/word_hooks/", json=TRICK_BODY).json() == first
    assert len(calls) == 1
    # Another attempt is a new call.
    client.post("/word_hooks/", json={**TRICK_BODY, "attempt": 1, "avoid": ["사과: 'saw a guava'."]})
    assert len(calls) == 2


def test_limits_errors_and_bad_requests(client, monkeypatch):
    assert client.post("/word_hooks/", json={**TRICK_BODY, "kind": "joke"}).status_code == 400
    fake_model(monkeypatch, "not json")
    assert client.post("/word_hooks/", json=TRICK_BODY).status_code == 502
    calls = fake_model(monkeypatch, json.dumps({"tricks": []}))
    monkeypatch.setattr(main, "_usage_check_and_increment", lambda *args: False)
    response = client.post("/word_hooks/", json={**TRICK_BODY, "word": "배"})
    assert response.status_code == 429
    assert calls == []
