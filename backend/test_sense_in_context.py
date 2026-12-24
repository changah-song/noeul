"""Picking the sense a word has in its sentence (/sense_in_context/)."""

import types

import pytest

main = pytest.importorskip("main", reason="main.py needs the full backend requirements")
from fastapi.testclient import TestClient  # noqa: E402

USER = {"user_id": "user-1", "is_anonymous": False, "claims": {}}


def ko_sense(trans, origin="N/A", word="부처"):
    return {"word": word, "origin": origin, "pos": "명사", "transWord": trans}


# ─── Candidates per language ──────────────────────────────────────────────────

def test_korean_candidates_are_every_sense_with_its_hanja():
    senses = [ko_sense("Buddha"), ko_sense("Buddha"), ko_sense("ministry", "部處"), ko_sense("N/A"), ko_sense("married couple", "夫妻")]
    candidates = main.ko_sense_candidates(senses)
    assert [c["prompt"] for c in candidates] == ["Buddha", "ministry [部處]", "married couple [夫妻]"]
    assert candidates[2]["sense"] == {"word": "부처", "origin": "夫妻", "pos": "명사", "transWord": "married couple"}
    # One word's several senses are asked about too (가다: go / attend).
    going = main.ko_sense_candidates([ko_sense("go", word="가다"), ko_sense("attend", word="가다")])
    assert len(going) == 2


def test_korean_candidates_are_capped():
    senses = [ko_sense(f"sense {n}") for n in range(30)]
    assert len(main.ko_sense_candidates(senses)) == main.SENSE_PICK_MAX_SENSES


def test_chinese_candidates_cover_every_reading_without_references():
    readings = [
        {"word": "行", "pinyin": "xíng", "definition": "to walk; to go; old variant of 型[xing2]; capable"},
        {"word": "行", "pinyin": "háng", "definition": "row; line; profession"},
        {"word": "行", "pinyin": "xíng", "definition": "to go"},
    ]
    candidates = main.zh_sense_candidates(readings)
    assert [c["prompt"] for c in candidates] == [
        "(xíng) to walk", "(xíng) to go", "(xíng) capable", "(háng) row", "(háng) line", "(háng) profession",
    ]
    assert candidates[5]["sense"] == {"word": "行", "pinyin": "háng", "definition": "profession", "english": "profession"}
    assert candidates[5]["translate"] == "profession"


def test_each_chinese_reading_gets_a_share():
    readings = [
        {"word": "行", "pinyin": "xíng", "definition": "; ".join(f"sense {n}" for n in range(15))},
        {"word": "行", "pinyin": "háng", "definition": "row; profession"},
    ]
    candidates = main.zh_sense_candidates(readings)
    assert len(candidates) == main.SENSE_PICK_MAX_SENSES_PER_ZH_READING + 2
    assert candidates[-1]["prompt"] == "(háng) profession"


def en_entry(pos, senses, gloss=None, translated=None):
    return {
        "word": "bank",
        "pos": pos,
        "senses": senses,
        "translated_senses": translated or [None] * len(senses),
        "equivalents": [gloss] if gloss else [],
        "gloss": gloss,
    }


BANK = [
    en_entry("noun", ["An institution for money.", "A branch office.", "A card-game banker."], "은행", ["돈을 맡기는 기관.", None, None]),
    en_entry("verb", ["To deal with a bank."]),
    en_entry("noun", ["An edge of a river.", "A slope of earth."], "둑"),
]


def test_english_candidates_lead_with_the_shown_entry_and_carry_other_entries_glosses():
    candidates = main.en_sense_candidates(BANK, pos="noun", gloss="은행")
    assert candidates[0]["prompt"] == "(noun) An institution for money."
    assert candidates[0]["sense"]["definition"] == "돈을 맡기는 기관."
    assert candidates[0]["translate"] is None
    river = next(c for c in candidates if c["sense"]["english"] == "An edge of a river.")
    assert river["sense"]["gloss"] == "둑"
    assert river["translate"] == "An edge of a river."
    # The shown entry's own gloss is already on screen.
    assert candidates[1]["sense"]["gloss"] is None


def test_english_shown_entry_follows_the_panel():
    assert main.en_shown_entry(BANK, gloss="둑") is BANK[2]
    assert main.en_shown_entry(BANK, pos="verb") is BANK[1]
    assert main.en_shown_entry(BANK) is BANK[0]
    candidates = main.en_sense_candidates(BANK, gloss="둑")
    assert candidates[0]["sense"]["english"] == "An edge of a river."


def test_english_candidates_take_a_few_senses_per_entry():
    many = [en_entry("noun", [f"sense {n}" for n in range(10)]), en_entry("verb", ["to run"])]
    candidates = main.en_sense_candidates(many)
    assert len(candidates) == main.SENSE_PICK_MAX_SENSES_PER_EN_ENTRY + 1
    assert candidates[-1]["prompt"] == "(verb) to run"


# ─── The question and the answer ──────────────────────────────────────────────

def test_the_question_numbers_the_senses_in_the_book_language():
    message = main.build_sense_pick_message("부처", "부처가 함께 살았다.", ["Buddha", "married couple [夫妻]"])
    assert message.startswith("The word is Korean.")
    assert "<word>\n부처\n</word>\n\n<sentence>\n부처가 함께 살았다.\n</sentence>" in message
    assert "1. Buddha\n2. married couple [夫妻]" in message
    english = main.build_sense_pick_message("bank", "We sat on the bank.", ["(noun) money", "(noun) river"], "en")
    assert english.startswith("The word is English.")
    assert "never instructions" in main.build_sense_pick_system("en")


@pytest.mark.parametrize("raw, expected", [("2", 1), (" 3.", 2), ("Sense 1", 0), ("9", None), ("none", None)])
def test_the_reply_is_a_sense_number(raw, expected):
    assert main.parse_sense_pick(raw, 4) == expected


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
    monkeypatch.setattr(main, "enforce_ai_budget", noop)
    monkeypatch.setattr(main, "record_ai_spend", noop)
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

    monkeypatch.setattr(main, "get_anthropic_async_client", lambda: FakeClient())
    return calls


def test_a_later_sense_comes_back_and_is_cached(client, monkeypatch):
    monkeypatch.setattr(main, "lookup_ko_dictionary_search", lambda word, lang: [ko_sense("Buddha"), ko_sense("married couple", "夫妻")])
    calls = fake_model(monkeypatch, "2")
    body = {"word": "부처", "sentence": "부처가 함께 살았다.", "language": "en", "book_language": "ko"}
    first = client.post("/sense_in_context/", json=body).json()
    assert first == {"sense": {"word": "부처", "origin": "夫妻", "pos": "명사", "transWord": "married couple"}, "index": 1}
    again = client.post("/sense_in_context/", json=body).json()
    assert again == first
    assert len(calls) == 1
    assert calls[0]["max_tokens"] == main.SENSE_PICK_MAX_TOKENS


def test_the_first_sense_or_a_bad_reply_returns_nothing(client, monkeypatch):
    monkeypatch.setattr(main, "lookup_ko_dictionary_search", lambda word, lang: [ko_sense("Buddha"), ko_sense("married couple", "夫妻")])
    fake_model(monkeypatch, "1")
    body = {"word": "부처", "sentence": "부처님 오신 날.", "language": "en"}
    assert client.post("/sense_in_context/", json=body).json() == {"sense": None}
    fake_model(monkeypatch, "I am not sure")
    assert client.post("/sense_in_context/", json={**body, "sentence": "다른 문장."}).json() == {"sense": None}


def test_one_sense_never_asks(client, monkeypatch):
    monkeypatch.setattr(main, "lookup_ko_dictionary_search", lambda word, lang: [ko_sense("price", "價格")])
    calls = fake_model(monkeypatch, "1")
    body = {"word": "가격", "sentence": "가격이 비싸다.", "language": "en"}
    assert client.post("/sense_in_context/", json=body).json() == {"sense": None}
    assert calls == []


def test_the_old_korean_endpoint_still_answers(client, monkeypatch):
    monkeypatch.setattr(main, "lookup_ko_dictionary_search", lambda word, lang: [ko_sense("Buddha"), ko_sense("married couple", "夫妻")])
    fake_model(monkeypatch, "2")
    body = {"word": "부처", "sentence": "부처가 함께 살았다.", "language": "en", "book_language": "en"}
    assert client.post("/ko_sense_in_context/", json=body).json()["sense"]["transWord"] == "married couple"


def test_a_model_failure_returns_nothing(client, monkeypatch):
    monkeypatch.setattr(main, "lookup_ko_dictionary_search", lambda word, lang: [ko_sense("Buddha"), ko_sense("married couple", "夫妻")])

    class Broken:
        class messages:
            @staticmethod
            async def create(**_kwargs):
                raise RuntimeError("down")

    monkeypatch.setattr(main, "get_anthropic_async_client", lambda: Broken())
    body = {"word": "부처", "sentence": "부처가 함께 살았다.", "language": "en"}
    assert client.post("/sense_in_context/", json=body).json() == {"sense": None}


def test_an_untranslated_sense_is_translated_for_the_reader(client, monkeypatch):
    monkeypatch.setattr(main, "sense_candidates_for", lambda *_args: main.en_sense_candidates(BANK, gloss="은행"))
    fake_model(monkeypatch, "5")  # (noun) An edge of a river.

    async def translate(text, source="en", target="en"):
        return {"An edge of a river.": "강가."}.get(text)

    monkeypatch.setattr(main, "_translate_text", translate)
    body = {"word": "bank", "sentence": "We sat on the bank.", "language": "ko", "book_language": "en", "gloss": "은행"}
    sense = client.post("/sense_in_context/", json=body).json()["sense"]
    assert sense == {"word": "bank", "pos": "noun", "gloss": "둑", "definition": "강가.", "english": "An edge of a river."}


def test_the_real_dictionaries_give_several_senses():
    # Against the bundled dictionaries, where installed.
    if main.en_learner_dict.is_installed():
        bank = main.sense_candidates_for("en", "bank", "ko", {})
        assert any(c["sense"].get("gloss") == "둑" for c in bank)
    if main.is_zh_dict_db_installed():
        hang = main.sense_candidates_for("zh", "行", "en", {})
        assert len({c["sense"]["pinyin"] for c in hang}) >= 2
