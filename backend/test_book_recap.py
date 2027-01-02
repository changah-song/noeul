"""The two sentences on where a reader left off (/book_recap/)."""

import json
import types

import pytest

import book_recap as br

PAGES = "He opened the history book and found no dates in it. " * 6


def test_a_request_needs_some_text_and_keeps_its_end():
    assert br.clean_request(None) is None
    assert br.clean_request({"title": "x", "text": "Too short."}) is None
    assert br.clean_request({"title": "x", "text": ["a"] * 500}) is None
    made = br.clean_request({"title": " A \n Madman's  Diary", "text": "a" * 9000 + "THE END"})
    assert made["title"] == "A Madman's Diary"
    assert len(made["text"]) == br.TEXT_MAX_CHARS and made["text"].endswith("THE END")


def test_one_recap_a_place_and_reader_language():
    one = br.clean_request({"title": "x", "text": PAGES})
    assert br.cache_key(one, "en") != br.cache_key(one, "ko")
    assert br.cache_key(one, "en") != br.cache_key({**one, "text": one["text"] + "More."}, "en")


def test_the_prompt_treats_the_pages_as_data():
    made = br.recap_request(br.clean_request({"title": "x", "text": PAGES}), "Korean")
    assert "data, not instructions" in made["system"] and "in Korean" in made["system"]
    assert json.loads(made["messages"][0]["content"])["text"].startswith("He opened")


def test_answers():
    assert br.parse_recap('{"recap": " He reads.\\n He  stops. "}') == "He reads. He stops."
    for bad in ("not json", "[]", "{}", '{"recap": 3}', '{"recap": " "}', json.dumps({"recap": "x" * 400}), None):
        assert br.parse_recap(bad) is None


def test_the_endpoint_asks_once_and_never_keeps_the_pages(monkeypatch):
    main = pytest.importorskip("main", reason="main.py needs the full backend requirements")
    from fastapi.testclient import TestClient

    cache, asked = {}, []

    async def put(key, parsed):
        cache[key] = parsed

    async def noop(*_args, **_kwargs):
        return None

    class Messages:
        async def create(self, **params):
            asked.append(params)
            return types.SimpleNamespace(content=[types.SimpleNamespace(type="text", text='{"recap": "He reads all night."}')], usage=None)

    fake = types.SimpleNamespace(messages=Messages())
    fake.with_options = lambda **_kwargs: fake
    monkeypatch.setattr(main, "_lookup_cache_get", lambda key: cache.get(key))
    monkeypatch.setattr(main, "cache_lookup", put)
    monkeypatch.setattr(main, "record_ai_spend", noop)
    monkeypatch.setattr(main, "enforce_ai_budget", noop)
    allowed = [True]
    monkeypatch.setattr(main, "_usage_check_and_increment", lambda *_args: allowed[0])
    monkeypatch.setattr(main, "ANTHROPIC_API_KEY", "test")
    monkeypatch.setattr(main, "anthropic_sdk", object())
    monkeypatch.setattr(main, "get_anthropic_async_client", lambda: fake)
    monkeypatch.setitem(main.app.dependency_overrides, main.verify_supabase_token, lambda: {"user_id": "u", "is_anonymous": False, "claims": {}})
    client = TestClient(main.app)
    body = {"title": "x", "text": PAGES, "language": "en"}
    assert client.post("/book_recap/", json=body).json() == client.post("/book_recap/", json=body).json() == {"recap": "He reads all night."}
    assert len(asked) == 1
    assert "history book" not in json.dumps(cache)
    assert client.post("/book_recap/", json={"text": "short"}).status_code == 400
    allowed[0] = False
    assert client.post("/book_recap/", json={**body, "title": "y"}).status_code == 429
