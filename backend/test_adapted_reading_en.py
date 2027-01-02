import json
import os

import adapted_reading as ar
import adapted_reading_en as en
import adapted_reading_ko as ko

HERE = os.path.dirname(os.path.abspath(__file__))
DIFFICULTY = {"walk": -2.6, "rabbit": -1.0, "astonish": 1.6, "peculiar": 1.2}


def segment(text):
    """Stands in for spaCy: every word but the grammar ones carries meaning."""
    return [(word.lower(), "NOUN") for word in en.WORD.findall(text) if word.lower() not in ("the", "a", "and", "to")]


def test_word_difficulty():
    assert en.word_difficulty(rank=1, zipf=6.0) < en.word_difficulty(rank=5, zipf=3.0)
    # A common word the CEFR list puts at the top goes by how common it is.
    assert en.word_difficulty(rank=6, zipf=5.0) == ko.word_difficulty(zipf=5.0)
    assert en.word_difficulty() == ko.word_difficulty()


def test_lexicon_follows_the_readers_level():
    beginner, advanced = en.EnglishLexicon(DIFFICULTY, -1.5), en.EnglishLexicon(DIFFICULTY, 2.0)
    assert beginner.p_known("walk") > 0.7
    assert beginner.p_known("peculiar") < 0.5 < advanced.p_known("peculiar")
    assert en.EnglishLexicon(DIFFICULTY, 2.0, saved=["Walk"]).p_known("walk") == ko.SAVED_P


def test_content_words():
    tokens = [("The", "the", "DET"), ("rabbits", "rabbit", "NOUN"), ("ran", "run", "VERB"),
              ("to", "to", "PART"), ("Alice", "Alice", "PROPN"), ("3", "3", "NUM"), ("quickly", "quickly", "ADV")]
    assert [word for word, _tag in en.content_words(tokens)] == ["rabbit", "run", "quickly"]


def test_clean_request_and_lengths():
    request = ar.clean_request({
        "language": "en", "topic": " Honey bee ", "minutes": 5, "level": -1.5, "known_words": 900,
        "saved_words": ["peculiar", "먹다", "give up"],
    }, "article")
    assert request["topic"] == "Honey bee" and "peculiar" in request["saved_words"] and "먹다" not in request["saved_words"]
    low, high = ar.length_range(request)
    assert 250 < low < high < 500
    assert ar.length_range({**request, "level": 2.0})[0] > high


def test_prompts_are_in_english_and_count_words():
    request = ar.clean_request({"language": "en", "book_id": "alice", "episode": 2, "minutes": 5, "level": -1.5}, "classic")
    made = ar.build_classic_request(request, "Alice’s Adventures in Wonderland", "Alice was beginning to get very tired.")
    system = json.dumps(made["system"], ensure_ascii=False)
    assert "natural modern English" in system and "words: a hard limit" in system and "beginner" in system
    assert "{" not in en.reader_profile_text(-1.5, 900, ["peculiar"])


def test_check_counts_words():
    lexicon = en.EnglishLexicon(DIFFICULTY, -1.5)
    request = ar.clean_request({"language": "en", "topic": "x", "minutes": 5, "level": -1.5}, "article")
    check = ar.check_passage("A rabbit and a peculiar rabbit walk.", segment, lexicon, [], 5,
                             language="en", limits=ar.length_range(request))
    assert check.chars == 7
    assert check.too_short() and not check.too_long()
    assert "words" in ar.rewrite_message(check, "en")


def test_every_scene_is_short_enough_to_adapt():
    for book in ("alice", "holmes", "treasure"):
        with open(os.path.join(HERE, "data", "classics", book, "scenes.json"), encoding="utf-8") as handle:
            scenes = json.load(handle)
        assert len({scene["id"] for scene in scenes}) == len(scenes)
        assert all(300 < len(scene["text"]) < 6000 for scene in scenes), book
