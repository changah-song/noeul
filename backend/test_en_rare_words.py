"""English rare words: lemma repair (trellis, not "trelli") and the frequency
and name tagging that let the app underline a rare word with no entry.

These need the server module (main.py and its packages); CI's light
environment skips them. The dictionary's coverage of the classics is tested in
test_en_learner_dict.py."""
import pytest

pytest.importorskip("fastapi")
main = pytest.importorskip("main")


def test_a_lemma_with_no_entry_falls_back_to_the_written_word(monkeypatch):
    monkeypatch.setattr(main.en_learner_dict, "words_with_entries", lambda words: {"trellis", "door"} & set(words))
    stems, index, pos = main.repair_en_lemmas(
        ["trelli", "door", "epigram"],
        [
            {"surface": "trellis", "stem": "trelli"},
            {"surface": "door", "stem": "door"},
            {"surface": "epigram", "stem": "epigram"},
        ],
        {"trelli": "NOUN", "door": "NOUN", "epigram": "NOUN"},
    )
    assert stems == ["trellis", "door", "epigram"]
    assert {"surface": "trellis", "stem": "trellis"} in index
    assert pos["trellis"] == "NOUN"


def test_frequency_is_attached_and_unknown_proper_nouns_become_names(monkeypatch):
    monkeypatch.setattr(main.en_learner_dict, "zipf_frequencies", lambda words: {"trellis": 2.59})
    no_entry = lambda stem: {"stem": stem, "definition": None, "gloss": None}  # noqa: E731
    results, surfaces = main.attach_en_word_frequency(
        [
            {"stem": "trellis", "definition": "a frame", "gloss": None},
            no_entry("epigram"),
            no_entry("bracknell"),
        ],
        [{"surface": "trellis", "stem": "trellis"}],
        {"trellis": "NOUN", "epigram": "NOUN", "bracknell": "PROPN"},
        set(),
    )
    by_stem = {result["stem"]: result for result in results}
    assert by_stem["trellis"]["zipf"] == 2.59
    assert "zipf" not in by_stem["epigram"]
    assert by_stem["epigram"].get("pos") is None
    assert by_stem["bracknell"]["pos"] == main.EN_NAME_POS
    assert surfaces == [{"surface": "trellis", "stem": "trellis", "zipf": 2.59}]


# A slice of spaCy's English lemmatizer tables, so these run without the model.
LEMMA_TABLES = [
    ("VERB", {"planned": ["plan"]}, [["s", ""], ["ies", "y"], ["es", "e"], ["es", ""], ["ed", "e"], ["ed", ""], ["ing", "e"], ["ing", ""]]),
    ("ADJ", {"bigger": ["big"]}, [["er", ""], ["est", ""], ["er", "e"], ["est", "e"]]),
    ("NOUN", {"mice": ["mouse"]}, [["s", ""], ["ses", "s"], ["ves", "f"], ["ies", "y"]]),
]


@pytest.mark.parametrize(
    ("word", "base", "pos"),
    [
        ("cumbered", "cumber", "VERB"),
        ("Cumbered", "cumber", "VERB"),
        ("cumbering", "cumber", "VERB"),
        ("hoped", "hope", "VERB"),
        ("planned", "plan", "VERB"),
        ("stopped", "stop", "VERB"),
        ("bigger", "big", "ADJ"),
        ("sadder", "sad", "ADJ"),
        ("mice", "mouse", "NOUN"),
        ("wolves", "wolf", "NOUN"),
        ("speaketh", "speak", "VERB"),
        ("loveth", "love", "VERB"),
        ("knowest", "know", "VERB"),
    ],
)
def test_deinflections_include_the_base_form(word, base, pos):
    assert (base, pos) in main.en_deinflections(word, LEMMA_TABLES)


def test_deinflections_keep_a_doubled_stem_consonant_and_skip_short_words():
    assert ("fall", "VERB") in main.en_deinflections("falling", LEMMA_TABLES)
    assert ("fal", "VERB") not in main.en_deinflections("falling", LEMMA_TABLES)
    assert main.en_deinflections("bed", LEMMA_TABLES) == []
    assert main.en_deinflections("1812", LEMMA_TABLES) == []


def test_a_word_left_as_written_falls_back_to_its_base_form(monkeypatch):
    """A sentence-initial "Cumbered" read as a proper noun kept "cumbered" as
    its lemma, which has no entry: the app showed a machine gloss and no Save."""
    monkeypatch.setattr(main, "get_en_lemma_rule_tables", lambda: LEMMA_TABLES)
    monkeypatch.setattr(main.en_learner_dict, "words_with_entries", lambda words: {"cumber", "man"} & set(words))
    stems, index, pos = main.repair_en_lemmas(
        ["cumbered", "man", "epigram"],
        [
            {"surface": "Cumbered", "stem": "cumbered"},
            {"surface": "cumbered", "stem": "cumbered"},
            {"surface": "man", "stem": "man"},
            {"surface": "epigram", "stem": "epigram"},
        ],
        {"cumbered": "PROPN", "man": "NOUN", "epigram": "NOUN"},
    )
    assert stems == ["cumber", "man", "epigram"]
    assert {"surface": "Cumbered", "stem": "cumber"} in index
    assert {"surface": "cumbered", "stem": "cumber"} in index
    # A verb now, so it is never tagged a name for having no entry.
    assert pos["cumber"] == "VERB"
    assert pos["epigram"] == "NOUN"


def test_listed_irregular_forms_give_their_base_form():
    tables = [("VERB", {"ran": ["run"]}, []), ("NOUN", {"mice": ["mouse"]}, [])]
    assert main.en_listed_base_form("ran", tables) == ("run", "VERB")
    assert main.en_listed_base_form("Mice", tables) == ("mouse", "NOUN")
    assert main.en_listed_base_form("cumbered", tables) is None
