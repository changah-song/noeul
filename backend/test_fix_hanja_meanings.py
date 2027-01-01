"""The hand-corrected hanja meanings and word difficulty in the bundled hanja.db."""
import sqlite3
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DB = ROOT / "frontend" / "assets" / "data" / "hanja.db"
TSV = ROOT / "backend" / "data" / "hanja_meanings.tsv"


class BundledHanjaMeaningsTest(unittest.TestCase):
    def setUp(self):
        self.conn = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
        self.addCleanup(self.conn.close)

    def meaning(self, character):
        return self.conn.execute(
            "SELECT hun_english FROM hanja_characters WHERE character = ?", (character,)
        ).fetchone()[0]

    def test_common_characters_mean_what_they_mean(self):
        for character, word in {
            "山": "mountain", "病": "illness", "用": "use", "解": "untie", "共": "together", "感": "feel",
            "金": "gold", "不": "not", "車": "vehicle",
        }.items():
            self.assertIn(word, self.meaning(character), character)

    def test_every_hand_written_meaning_is_in_the_database(self):
        for line in TSV.read_text(encoding="utf-8").splitlines():
            if not line.strip() or line.startswith("#") or line.startswith("character\t"):
                continue
            character, eum, meaning = (line.split("\t") + ["", ""])[:3]
            rows = self.conn.execute(
                "SELECT hun_english FROM hanja_characters WHERE character = ? AND (? = '' OR eum = ?)",
                (character, eum, eum),
            ).fetchall()
            self.assertTrue(rows, character)
            self.assertIn((meaning,), rows, character)

    def test_every_word_has_a_difficulty(self):
        missing, low, high = self.conn.execute(
            "SELECT SUM(difficulty IS NULL), MIN(difficulty), MAX(difficulty) FROM hanja_words"
        ).fetchone()
        self.assertEqual(missing, 0)
        self.assertGreaterEqual(low, 0)
        self.assertLessEqual(high, 1)


if __name__ == "__main__":
    unittest.main()
