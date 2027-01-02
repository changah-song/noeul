"""Write the app's copy of the classics list, so the picker on Home shows before
the server has answered, and to readers without an account.

Each book with its name, its line and its first episode's cover, in every
interface language. Run after changing data/classics:

    python export_classics_preview.py
"""

import json
import os

import main

PATH = os.path.join(
    os.path.dirname(os.path.abspath(__file__)),
    "..", "frontend", "assets", "data", "classic-books", "catalog.json",
)
LANGUAGES = ("en", "fr", "es", "ar", "mn", "vi", "th", "id", "ru", "zh", "zh-Hant", "ko", "ja", "pt")


def classics_preview() -> dict[str, list[dict]]:
    """{language being learned: {interface language: books}}"""
    learned = sorted({book.get("language") for book in main.adapted_classics().values()})
    return {
        language: {
            interface: [
                book | {"covers": book["covers"][:1]}
                for book in main.adapted_catalog_payload(language, interface)
            ]
            for interface in LANGUAGES
        }
        for language in learned
    }


if __name__ == "__main__":
    with open(PATH, "w", encoding="utf-8") as handle:
        json.dump(classics_preview(), handle, ensure_ascii=False, indent=1)
        handle.write("\n")
