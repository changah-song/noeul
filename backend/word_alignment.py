"""Which words of a sentence's translation say the word a reader tapped.

The lookup panel shows the translation of the tapped word's sentence and marks
the matching words in it. A translation doesn't say which of its words go with
which, so a Claude model (TRANSLATE_MODEL, Haiku) is asked. The answer comes
back as pieces copied from the translation ("turned" and "off"), each with
which occurrence is meant when the same text appears more than once.

No FastAPI or SDK import, so CI can test it; main.py owns the endpoint.
"""

from __future__ import annotations

import json
from typing import Any

from translation import language_name

MAX_TOKENS = 300
MAX_WORD_CHARS = 64
# More pieces than this is a model that lost track, not a match.
MAX_PIECES = 6

PIECES_SCHEMA = {
    "type": "object",
    "properties": {
        "pieces": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"text": {"type": "string"}, "occurrence": {"type": "integer"}},
                "required": ["text", "occurrence"],
                "additionalProperties": False,
            },
        },
    },
    "required": ["pieces"],
    "additionalProperties": False,
}


def mark_word(sentence: str, word: str, start: Any = None) -> str:
    """The sentence with the tapped word in 【】. `start` is where it sits; when
    that is missing or wrong, the word is marked only if it appears once (the
    wrong one of two would be worse than none)."""
    if isinstance(start, bool) or not isinstance(start, int) or start < 0 \
            or sentence[start:start + len(word)] != word:
        if sentence.count(word) != 1:
            return sentence
        start = sentence.index(word)
    return f"{sentence[:start]}【{word}】{sentence[start + len(word):]}"


def alignment_request(
    sentence: str, word: str, translation: str, *, source: str, target: str, start: Any = None
) -> dict:
    """`source`/`target` are normalized codes (translation.normalize_language_code).
    The same request shape as translation.claude_translation_request."""
    from_name, to_name = language_name(source), language_name(target)
    return {
        "system": (
            f"You match words between a {from_name} sentence and its {to_name} translation, for someone "
            f"learning {from_name}. You get the sentence, one word from it (marked with 【】 in the sentence) "
            "and the translation. Find the words of the translation that say what that word says in this "
            "sentence: all of them, and only them. Leave out neighbours that translate other words, and "
            "articles. Give them as pieces copied exactly from the translation: one piece for words next to "
            'each other, separate pieces for words that are apart ("turned" and "off"). "occurrence" is 1, '
            "unless the same text also appears earlier in the translation: then it says which one is meant, "
            "counting from 1. Translations often leave small words out, above all pronouns (her, 그는), articles "
            "and particles, or fold them into another word. When no words of the translation say this word, give "
            "no pieces: never the nearest thing, and never a word that says something else."
        ),
        "messages": [{
            "role": "user",
            "content": f"Sentence: {mark_word(sentence, word, start)}\nWord: {word}\nTranslation: {translation}",
        }],
        "max_tokens": MAX_TOKENS,
        "output_format": {"type": "json_schema", "schema": PIECES_SCHEMA},
    }


def parse_alignment(raw: str, translation: str) -> list[dict]:
    """The pieces that really are in the translation. ValueError when the
    answer isn't usable at all."""
    try:
        items = json.loads(raw).get("pieces")
    except (AttributeError, TypeError) as error:
        raise ValueError("not an object") from error
    if not isinstance(items, list) or len(items) > MAX_PIECES:
        raise ValueError("no usable pieces")
    pieces = []
    for item in items:
        text = item.get("text") if isinstance(item, dict) else None
        text = text.strip() if isinstance(text, str) else ""
        count = translation.count(text) if text else 0
        if not count:
            continue
        occurrence = item.get("occurrence")
        if isinstance(occurrence, bool) or not isinstance(occurrence, int) or not 1 <= occurrence <= count:
            occurrence = 1
        piece = {"text": text, "occurrence": occurrence}
        if piece not in pieces:
            pieces.append(piece)
    return pieces
