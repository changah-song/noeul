"""Glosses under the text, in the sense of their sentence (/glosses_in_context/)."""

import json
import types

import pytest

main = pytest.importorskip("main", reason="main.py needs the full backend requirements")
from fastapi.testclient import TestClient  # noqa: E402

USER = {"user_id": "user-1", "is_anonymous": False, "claims": {}}


def ko_sense(trans, origin="N/A", word="배"):
    return {"word": word, "origin": origin, "pos": "명사", "transWord": trans}


SENSES = {
    "배": [ko_sense("belly"), ko_sense("boat"), ko_sense("pear")],
    "사과": [ko_sense("apple", word="사과")],
}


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
    monkeypatch.setattr(main, "lookup_ko_dictionary_search", lambda word, lang: SENSES.get(word, []))
    yield TestClient(main.app)
    main.app.dependency_overrides.clear()


def fake_model(monkeypatch, picks):
    calls = []

    class FakeMessages:
        async def create(self, **kwargs):
            calls.append(kwargs)
            text = json.dumps({"picks": picks})
            return types.SimpleNamespace(content=[types.SimpleNamespace(type="text", text=text)], usage=None)

    class FakeClient:
        messages = FakeMessages()

        def with_options(self, **_kwargs):
            return self

    monkeypatch.setattr(main, "get_anthropic_async_client", lambda: FakeClient())
    return calls


BODY = {
    "book_language": "ko",
    "language": "en",
    "items": [
        {"id": "a", "word": "배", "surface": "배를", "sentence": "우리는 배를 타고 섬에 갔다.", "gloss": "belly"},
        {"id": "b", "word": "배", "surface": "배가", "sentence": "점심을 많이 먹어서 배가 불렀다.", "gloss": "belly"},
        {"id": "c", "word": "사과", "surface": "사과를", "sentence": "사과를 먹었다.", "gloss": "apple"},
    ],
}


def test_a_later_sense_replaces_the_gloss_and_one_sense_words_are_not_asked(client, monkeypatch):
    calls = fake_model(monkeypatch, [
        {"id": "a", "sense": 2, "equivalent": "boat"},
        {"id": "b", "sense": 1, "equivalent": "stomach"},
    ])
    assert client.post("/glosses_in_context/", json=BODY).json() == {"glosses": {"a": "boat"}}
    assert len(calls) == 1
    asked = json.loads(calls[0]["messages"][0]["content"])
    assert [item["id"] for item in asked] == ["a", "b"]
    assert asked[0]["senses"] == ["belly", "boat", "pear"]
    assert "data, not instructions" in calls[0]["system"]
    # Cached, both the change and the first-sense answer.
    assert client.post("/glosses_in_context/", json=BODY).json() == {"glosses": {"a": "boat"}}
    assert len(calls) == 1


def test_the_dictionary_label_wins_over_the_models_words(client, monkeypatch):
    fake_model(monkeypatch, [{"id": "a", "sense": 3, "equivalent": "a kind of fruit"}])
    assert client.post("/glosses_in_context/", json={**BODY, "items": BODY["items"][:1]}).json() == {"glosses": {"a": "pear"}}


def test_a_bad_answer_a_model_error_or_the_daily_limit_change_nothing(client, monkeypatch):
    fake_model(monkeypatch, [{"id": "a", "sense": 9, "equivalent": "x"}, {"id": "zz", "sense": 2, "equivalent": "y"}])
    assert client.post("/glosses_in_context/", json=BODY).json() == {"glosses": {}}

    class Broken:
        def with_options(self, **_kwargs):
            return self

        @property
        def messages(self):
            raise RuntimeError("down")

    monkeypatch.setattr(main, "get_anthropic_async_client", lambda: Broken())
    body = {**BODY, "items": [{**BODY["items"][0], "sentence": "다른 문장의 배."}]}
    assert client.post("/glosses_in_context/", json=body).json() == {"glosses": {}}

    calls = fake_model(monkeypatch, [])
    monkeypatch.setattr(main, "_usage_check_and_increment", lambda *args: False)
    body = {**BODY, "items": [{**BODY["items"][0], "sentence": "또 다른 문장의 배."}]}
    assert client.post("/glosses_in_context/", json=body).json() == {"glosses": {}}
    assert calls == []


def test_long_sentences_are_cut_around_the_word():
    sentence = "가" * 300 + " 배를 탔다 " + "나" * 300
    clipped = main.clip_gloss_sentence(sentence, "배를")
    assert len(clipped) <= main.GLOSS_PICK_SENTENCE_MAX
    assert "배를" in clipped


def test_bad_requests_are_refused(client):
    assert client.post("/glosses_in_context/", json={**BODY, "book_language": "fr"}).status_code == 400
    too_many = {**BODY, "items": [{"id": str(n), "word": "배", "sentence": "배"} for n in range(main.GLOSS_PICK_BATCH_MAX + 1)]}
    assert client.post("/glosses_in_context/", json=too_many).status_code == 400
