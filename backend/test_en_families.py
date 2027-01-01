"""The word families in the bundled en_families.db (scripts/build_en_families.py)."""
import sqlite3
import unittest
from pathlib import Path

DB = Path(__file__).resolve().parent.parent / "frontend/assets/data/en_families.db"


class BundledEnFamiliesTest(unittest.TestCase):
    def setUp(self):
        self.conn = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
        self.addCleanup(self.conn.close)

    def parts(self, word):
        return [f"{kind} {name}" for kind, name in self.conn.execute(
            "SELECT p.kind, p.name FROM en_word_parts wp JOIN en_parts p ON p.id = wp.part_id "
            "JOIN en_words w ON w.id = wp.word_id WHERE w.word = ? ORDER BY wp.position", (word,))]

    def test_split_by_root_by_affix_and_as_a_compound(self):
        self.assertEqual(self.parts("inspector"), ["prefix in", "root spec", "suffix er"])
        self.assertEqual(self.parts("unhappiness"), ["prefix un", "base happy", "suffix ness"])
        self.assertEqual(self.parts("bedroom"), ["base bed", "base room"])
        # The o of photograph only links its two roots.
        self.assertEqual(self.parts("photograph"), ["root phot", "root gram"])

    def test_spelling_alone_does_not_split_a_word(self):
        for word in ("corner", "button", "business", "number", "mother", "carpet", "understand", "animal", "flower", "poker"):
            with self.subTest(word=word):
                self.assertNotIn(self.parts(word)[-1], {"base on", "suffix er", "base ton", "base pet", "base stand", "suffix al"})
        self.assertEqual(self.parts("rated"), ["root rat", "suffix ed"])

    def test_a_word_with_two_roots_shows_both(self):
        self.assertEqual(self.parts("university"), ["root un", "root vers", "suffix ity"])
        self.assertEqual(self.parts("universally"), ["root un", "root vers", "suffix al", "suffix ly"])

    def test_a_rare_word_has_parts_but_is_not_listed_under_other_words(self):
        self.assertEqual(self.parts("fireside"), ["base fire", "base side"])
        listed = "SELECT MIN(depth) FROM en_word_parts wp JOIN en_words w ON w.id = wp.word_id WHERE w.word = ?"
        self.assertEqual(self.conn.execute(listed, ("fireside",)).fetchone()[0], 2)
        self.assertEqual(self.conn.execute(listed, ("fireplace",)).fetchone()[0], 0)
        for word in ("checkmate", "cellist", "sportswear"):
            self.assertEqual(self.parts(word), [])

    def test_the_two_meanings_of_in_are_told_apart(self):
        sql = ("SELECT p.en FROM en_word_parts wp JOIN en_parts p ON p.id = wp.part_id JOIN en_words w ON w.id = wp.word_id "
               "WHERE w.word = ? AND p.kind = 'prefix'")
        meanings = {word: self.conn.execute(sql, (word,)).fetchone()[0] for word in ("inspect", "inbox", "incredible", "impossible")}
        self.assertEqual(meanings, {"inspect": "in, into", "inbox": "in, into", "incredible": "not", "impossible": "not"})

    def test_every_piece_lies_in_its_word_and_has_a_meaning(self):
        self.assertEqual(self.conn.execute(
            "SELECT COUNT(*) FROM en_word_parts wp JOIN en_words w ON w.id = wp.word_id "
            "WHERE wp.length < 1 OR wp.start + wp.length > LENGTH(w.word)").fetchone()[0], 0)
        self.assertEqual(self.conn.execute(
            "SELECT COUNT(*) FROM en_parts WHERE word_id IS NULL AND (en = '' OR ko = '' OR zh = '' OR zh_hant = '')").fetchone()[0], 0)

    def test_crude_words_are_not_listed(self):
        self.assertIsNone(self.conn.execute("SELECT 1 FROM en_words WHERE word IN ('asshole', 'slutty', 'pornhub')").fetchone())


if __name__ == "__main__":
    unittest.main()
