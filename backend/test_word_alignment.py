"""Matching a tapped word to its words in the translation (/word_in_translation/)."""

import json

import pytest

import word_alignment as wa

LIGHT = "He went into the room and turned the light off."


def answer(*pieces):
    return json.dumps({"pieces": [{"text": text, "occurrence": n} for text, n in pieces]})


def test_the_tapped_one_of_two_is_marked():
    sentence = "the best of times, the worst of times"
    assert wa.mark_word(sentence, "times", 32) == "the best of times, the worst of 【times】"
    # Two of them and no usable place: neither is marked.
    assert wa.mark_word(sentence, "times") == sentence
    assert wa.mark_word(sentence, "times", 3) == sentence
    assert wa.mark_word(sentence, "best", 99) == "the 【best】 of times, the worst of times"


def test_the_request_names_the_languages_and_the_word():
    request = wa.alignment_request("불을 껐다.", "껐다", LIGHT, source="ko", target="en")
    assert "Korean sentence and its English translation" in request["system"]
    assert request["messages"][0]["content"] == f"Sentence: 불을 【껐다】.\nWord: 껐다\nTranslation: {LIGHT}"


def test_pieces_come_back_in_order_and_apart():
    assert wa.parse_alignment(answer(("turned", 1), ("off", 1)), LIGHT) == [
        {"text": "turned", "occurrence": 1}, {"text": "off", "occurrence": 1},
    ]


def test_text_that_is_not_in_the_translation_is_dropped():
    assert wa.parse_alignment(answer(("switched", 1), ("off", 7), ("", 1)), LIGHT) == [{"text": "off", "occurrence": 1}]
    assert wa.parse_alignment(answer(), LIGHT) == []


@pytest.mark.parametrize("raw", ["not json", "[]", '{"pieces": null}', answer(*[("the", 1)] * 7)])
def test_an_unusable_answer_is_an_error(raw):
    with pytest.raises(ValueError):
        wa.parse_alignment(raw, LIGHT)


# ─── The endpoint ─────────────────────────────────────────────────────────────

BODY = {"sentence": "불을 껐다.", "word": "껐다", "translation": LIGHT, "source": "ko", "target": "en", "start": 3}


@pytest.fixture
def app(monkeypatch):
    main = pytest.importorskip("main", reason="main.py needs the full backend requirements")
    from fastapi.testclient import TestClient

    main.app.dependency_overrides[main.verify_supabase_token] = lambda: {
        "user_id": "user-1", "is_anonymous": False, "claims": {},
    }
    cache = {}

    async def put(key, parsed):
        cache[key] = parsed

    async def noop(*_args, **_kwargs):
        return None

    monkeypatch.setattr(main, "_lookup_cache_get", cache.get)
    monkeypatch.setattr(main, "cache_lookup", put)
    monkeypatch.setattr(main, "enforce_ai_budget", noop)
    monkeypatch.setattr(main, "record_ai_spend", noop)
    yield main, TestClient(main.app)
    main.app.dependency_overrides.clear()


def reply(main, monkeypatch, text, stop_reason="end_turn"):
    calls = []

    async def call(request, **_kwargs):
        calls.append(request)
        return text, stop_reason, None

    monkeypatch.setattr(main, "_claude_translation_call", call)
    return calls


def test_the_match_comes_back_and_is_cached(app, monkeypatch):
    main, client = app
    calls = reply(main, monkeypatch, answer(("turned", 1), ("off", 1)))
    first = client.post("/word_in_translation/", json=BODY).json()
    assert [piece["text"] for piece in first["pieces"]] == ["turned", "off"]
    assert client.post("/word_in_translation/", json=BODY).json() == first
    assert len(calls) == 1


def test_no_match_is_an_answer_and_a_failure_is_not(app, monkeypatch):
    main, client = app
    reply(main, monkeypatch, "garbled")
    assert client.post("/word_in_translation/", json=BODY).json() == {"pieces": None}
    reply(main, monkeypatch, answer(("turned", 1)), stop_reason="max_tokens")
    assert client.post("/word_in_translation/", json=BODY).json() == {"pieces": None}
    # Neither failure was kept.
    reply(main, monkeypatch, answer())
    assert client.post("/word_in_translation/", json=BODY).json() == {"pieces": []}


def test_a_word_that_is_not_in_the_sentence_never_asks(app, monkeypatch):
    main, client = app
    calls = reply(main, monkeypatch, answer(("off", 1)))
    assert client.post("/word_in_translation/", json={**BODY, "word": "켰다"}).json() == {"pieces": []}
    assert client.post("/word_in_translation/", json={**BODY, "target": "ko"}).json() == {"pieces": []}
    assert client.post("/word_in_translation/", json={**BODY, "word": 3}).status_code == 400
    assert calls == []
