"""The word families in the bundled zh_characters.db (scripts/build_zh_families.py)."""
import sqlite3
import unittest
from pathlib import Path

DB = Path(__file__).resolve().parent.parent / "frontend/assets/data/zh_characters.db"


class BundledZhFamiliesTest(unittest.TestCase):
    def setUp(self):
        self.conn = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
        self.addCleanup(self.conn.close)

    def one(self, sql, *params):
        return self.conn.execute(sql, params).fetchone()

    def test_everyday_reading_of_a_pair_split_by_a_neutral_tone(self):
        self.assertEqual(self.one("SELECT pinyin, definition FROM zh_words WHERE word = '东西'"), ("dōng xi", "thing; stuff"))

    def test_a_character_keeps_a_meaning_for_each_reading(self):
        readings = dict(self.conn.execute("SELECT pinyin, meaning FROM zh_readings WHERE character = '行'"))
        self.assertIn("walk", readings["xíng"])
        self.assertIn("row", readings["háng"])

    def test_meaning_and_sound_parts(self):
        sql = "SELECT meaning_part, meaning_part_name, sound_part FROM zh_characters WHERE character = ?"
        self.assertEqual(self.one(sql, "情"), ("忄", "heart", "青"))
        # Listed as ideographic, with the sound part only in its note.
        self.assertEqual(self.one(sql, "快"), ("忄", "heart", "夬"))

    def test_a_sound_part_still_sounds_like_its_character(self):
        sql = "SELECT COALESCE(sound_part, '') FROM zh_characters WHERE character = ?"
        for character, part in {"星": "生", "妈": "马", "静": "争", "有": "", "都": "", "實": "", "替": "", "灰": ""}.items():
            with self.subTest(character=character):
                self.assertEqual(self.one(sql, character)[0], part)
        # Nor does the memory aid say so.
        self.assertEqual(self.one("SELECT story FROM zh_characters WHERE character = '灰'")[0], "The remains of a fire 火")

    def test_difficulty_is_on_the_apps_scale_and_follows_the_level(self):
        low, high = self.one("SELECT MIN(difficulty), MAX(difficulty) FROM zh_words")
        self.assertGreaterEqual(low, 0)
        self.assertLessEqual(high, 1)
        sql = "SELECT difficulty FROM zh_words WHERE word = ?"
        self.assertLess(self.one(sql, "东西")[0], self.one(sql, "心情")[0])

    def test_no_word_is_only_a_pointer_to_another(self):
        self.assertEqual(self.one("SELECT COUNT(*) FROM zh_words WHERE definition LIKE '%variant of%' OR definition = ''")[0], 0)


if __name__ == "__main__":
    unittest.main()
