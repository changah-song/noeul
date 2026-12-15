"""Prototype: a personalized adapted passage from a public-domain source.

Pipeline (one episode):
  1. draft    - the model adapts the source chunk to the reader's profile,
                weaving in a few of the reader's returning (saved) words.
  2. check    - code, not the model, segments the passage with jieba and
                estimates P(known) per word from HSK level, frequency (Zipf),
                the reader's saved words and their idiom weakness.
  3. rewrite  - if the episode has more new words than the reader's budget,
                the wrong length, or returning words are
                missing, the model gets the exact words to replace or add.
                Up to MAX_REWRITES rounds.

Not wired into the app. Run from backend/ with the backend venv:

  .venv/bin/python scripts/prototype_adapted_passage.py \
      --source <episode.txt> --profile <profile.md> --saved <saved.txt> \
      --minutes 3 --new-words 8 --out <report.md>

The profile, saved words and report hold one reader's data: keep them out of
the repo.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import re
import sqlite3
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path

import anthropic
import jieba
import jieba.posseg as pseg

BACKEND = Path(__file__).resolve().parent.parent
LEVELS_DB = BACKEND / "proficiency_levels.db"

# The budget is new words per episode, not a share of known words: at a fixed
# share, a longer episode brings more unknown words (98% of 1,000 words is 20).
# The reader picks the length; the share known follows from length and budget.
NEW_WORDS = 8              # default new-word budget per episode (--new-words)
UNKNOWN_P = 0.5            # below this, a word goes on the "you may not know" list
# The checker flags about twice the words the reader really misses: on the
# felt-test it listed 9 where the reader had 4. Its list is scaled by this to
# estimate real new words; reader marks would refine it per reader.
CHECKER_PRECISION = 0.45
MAX_REWRITES = 3
READING_TIME = {  # minutes -> Chinese characters, for an HSK 5 reader (~130 chars/min)
    3: (350, 480),
    5: (600, 780),
    10: (1150, 1450),
}
MIN_CHARS, MAX_CHARS = READING_TIME[3]

PRICES = {  # USD per million tokens (input, output)
    "claude-haiku-5-5": (0.10, 0.50),
    "claude-sonnet-5-5": (2.00, 10.00),
    "claude-opus-5-5": (4.00, 20.00),
}

# Proper nouns, numbers and punctuation don't count toward coverage.
SKIP_FLAGS = ("nr", "ns", "nt", "nz", "m", "x", "w", "eng")
HAN = re.compile(r"[一-鿿]")


# ---------------------------------------------------------------- checker ---

class Lexicon:
    def __init__(self, saved: set[str], names: set[str] = frozenset()):
        conn = sqlite3.connect(LEVELS_DB)
        self.hsk: dict[str, int] = {}
        for term, level in conn.execute(
            "select simplified, min(hsk_level) from chinese_hsk "
            "where hsk_system='new' group by simplified"
        ):
            self.hsk[term] = level
        self.zipf: dict[str, float] = dict(
            conn.execute("select term, zipf from word_features where language='zh' and zipf is not null")
        )
        conn.close()
        self.saved = saved
        # Story-bible names: segmented as one token and never counted.
        self.names = set(names)
        for name in self.names:
            jieba.add_word(name, freq=200000, tag="nr")

    def _from_parts(self, word: str) -> float | None:
        """jieba glues words (出不来, 不听话, 取回): score them from their parts,
        greedy longest match, like the app's compoundDifficulty. Only when every
        part is likely known; 筋斗 (筋 + 斗) stays a word of its own."""
        parts, i = [], 0
        while i < len(word):
            for j in range(len(word), i, -1):
                piece = word[i:j]
                if j - i == len(word):
                    continue
                # Only level-listed pieces or single characters: a frequency-listed
                # chunk like 跟我 would hide the known parts 跟 + 我.
                if piece in self.hsk or j - i == 1:
                    parts.append(piece)
                    i = j
                    break
            else:
                return None
        scores = [self.p_known(x, allow_parts=False) for x in parts]
        if min(scores) < 0.8:
            return None
        return min(scores) - 0.02

    def p_known(self, word: str, allow_parts: bool = True) -> float:
        """Hand-tuned to this reader's three felt-tests on 2026-12-14."""
        if word in self.saved:
            return 0.15
        level = self.hsk.get(word)
        zipf = self.zipf.get(word)
        base = {1: 0.995, 2: 0.995, 3: 0.995, 4: 0.99, 5: 0.98, 6: 0.85}.get(level)
        if base is None and level is None and len(word) > 1 and allow_parts:
            base = self._from_parts(word)
        if base is not None:
            p = base
        else:  # HSK 7-9 or ungraded: frequency decides
            z = zipf if zipf is not None else 0.0
            if z >= 4.5:
                p = 0.85
            elif z >= 4.0:
                p = 0.55
            elif z >= 3.5:
                p = 0.3
            else:
                p = 0.15
            # single common characters not in HSK lists are usually grammatical glue
            if len(word) == 1 and z >= 5:
                p = 0.995
        if len(word) == 4 and (level is None or level >= 6):
            p *= 0.6  # profile: idioms are a personal weak spot
        return p


@dataclass
class Check:
    tokens: int
    coverage: float
    unknown: list[tuple[str, float]]
    returning_found: list[str]
    returning_missing: list[str]
    chars: int

    @property
    def est_new(self) -> float:
        """Estimated words the reader really doesn't know."""
        return len(self.unknown) * CHECKER_PRECISION

    def within_budget(self) -> bool:
        # Half the budget or more, so each episode still teaches something.
        return NEW_WORDS * 0.5 <= self.est_new <= NEW_WORDS + 0.5

    def ok(self) -> bool:
        return self.within_budget() and not self.returning_missing and MIN_CHARS <= self.chars <= MAX_CHARS


def check_passage(text: str, lex: Lexicon, returning: list[str]) -> Check:
    words = []
    for w, flag in pseg.cut(text):
        if not HAN.search(w) or flag.startswith(SKIP_FLAGS) or w in lex.names:
            continue
        words.append(w)
    returning_found = [w for w in returning if w in text]
    seen: dict[str, float] = {}
    expected_unknown = 0.0
    for w in words:
        # A returning word was looked up before: count it as half-known.
        p = 0.5 if w in returning_found else lex.p_known(w)
        expected_unknown += 1 - p
        seen[w] = p
    unknown = sorted(
        ((w, p) for w, p in seen.items() if p < UNKNOWN_P and w not in returning_found),
        key=lambda x: x[1],
    )
    n = max(len(words), 1)
    return Check(
        tokens=len(words),
        coverage=1 - expected_unknown / n,
        unknown=unknown,
        returning_found=returning_found,
        returning_missing=[w for w in returning if w not in returning_found],
        chars=len(HAN.findall(text)),
    )


# -------------------------------------------------------------- generator ---

SYSTEM = """You adapt classic Chinese literature into short daily reading episodes for one language learner.

Rules:
- Write in modern simplified Chinese, plain narrative prose (白话). {lo}-{hi} Chinese characters:
  this is a hard limit. Don't squeeze the whole source in: adapt from the start of the source
  and stop at a natural break once you reach the length. The next episode continues from there.
- Stay faithful to the source: same events, same order, nothing invented. You may drop
  poems and long descriptive lists, and summarize them in a sentence.
- Write for the reader in the profile below. Use at most about {new_words} words this reader
  probably doesn't know in the whole episode; everything else should be words they know.
  A longer episode is therefore an easier, more relaxed read, not a harder one. Avoid
  four-character idioms and literary phrasing unless the profile says they are comfortable with them.
- Proper names (people, places) are fine; make their meaning clear from context.
- Each "returning word" must appear once, in exactly that form: never swap it for a synonym
  (if asked for 卵, write 卵, not 蛋). Put it where it fits the story.
- It should read like a story, not a vocabulary exercise.

Reply with the episode text only: no title, no notes, no pinyin.

<reader_profile>
{profile}
</reader_profile>"""

DRAFT = """<source>
{source}
</source>

Returning words to weave in: {returning}

Write episode 1."""

REWRITE = """A word checker read your episode for this reader.

{issues}

Rewrite the episode with as few changes as possible to fix this. Keep the story, length and style. Reply with the episode text only."""


@dataclass
class Run:
    model: str
    passage: str = ""
    checks: list[Check] = field(default_factory=list)
    input_tokens: int = 0
    output_tokens: int = 0
    seconds: float = 0.0
    stop: str = ""

    @property
    def cost(self) -> float:
        pin, pout = PRICES[self.model]
        return (self.input_tokens * pin + self.output_tokens * pout) / 1e6


def call(client, run: Run, system: str, messages: list[dict]) -> str:
    t0 = time.time()
    msg = client.messages.create(
        model=run.model,
        max_tokens=8000,
        system=system,
        messages=messages,
        output_config={"effort": "medium"},
    )
    run.seconds += time.time() - t0
    run.input_tokens += msg.usage.input_tokens
    run.output_tokens += msg.usage.output_tokens
    run.stop = msg.stop_reason
    if msg.stop_reason == "refusal":
        raise RuntimeError(f"{run.model} refused: {getattr(msg, 'stop_details', None)}")
    return "".join(b.text for b in msg.content if b.type == "text").strip()


def issues_text(c: Check) -> str:
    lines = []
    target = round(NEW_WORDS * 0.8 / CHECKER_PRECISION)  # in checker-list units
    if c.est_new > NEW_WORDS + 0.5:
        replace = len(c.unknown) - target
        hard = "、".join(w for w, _ in c.unknown)
        lines.append(
            f"Too many unfamiliar words. These are probably new to this reader: {hard}. "
            f"Replace about {replace} of them with plainer words, starting with the ones least "
            f"needed for the story, and keep the other {target}: the reader should still meet a few new words."
        )
    elif c.est_new < NEW_WORDS * 0.5:
        add = target - len(c.unknown)
        lines.append(
            f"Too easy: the reader knows almost every word. Where it reads naturally, use about {add} "
            "more specific, less common words (concrete nouns and vivid verbs suit this reader's gaps), "
            "not idioms."
        )
    if c.chars > MAX_CHARS:
        lines.append(f"Too long: {c.chars} characters. Cut to {MIN_CHARS + 30}-{MAX_CHARS - 30} by ending at "
                     "an earlier natural break (the next episode picks up there), not by summarizing.")
    elif c.chars < MIN_CHARS:
        lines.append(f"Too short: {c.chars} characters. Aim for {MIN_CHARS + 30}-{MAX_CHARS - 30}.")
    if c.returning_missing:
        lines.append("Missing returning words. Use each of these exact words once, not a synonym: "
                     + "、".join(c.returning_missing))
    return "\n".join(lines)


def generate(client, model: str, profile: str, source: str, returning: list[str], lex: Lexicon) -> Run:
    run = Run(model)
    system = SYSTEM.format(profile=profile, lo=MIN_CHARS + 30, hi=MAX_CHARS - 30, new_words=NEW_WORDS)
    messages = [{"role": "user", "content": DRAFT.format(source=source, returning="、".join(returning))}]
    text = call(client, run, system, messages)
    run.checks.append(check_passage(text, lex, returning))
    for _ in range(MAX_REWRITES):
        c = run.checks[-1]
        if c.ok():
            break
        messages += [
            {"role": "assistant", "content": text},
            {"role": "user", "content": REWRITE.format(issues=issues_text(c))},
        ]
        text = call(client, run, system, messages)
        run.checks.append(check_passage(text, lex, returning))
    run.passage = text
    return run


# ----------------------------------------------------------------- report ---

def report(runs: list[Run], returning: list[str]) -> str:
    out = ["# Adapted passage prototype: Journey to the West, episode 1", ""]
    out.append(f"Length {MIN_CHARS}-{MAX_CHARS} characters, new-word budget {NEW_WORDS}. "
               f"Returning words asked for: {'、'.join(returning)}.")
    out.append("")
    out.append("| Model | Rounds | Characters | Est. new words (per round) | Checker list | Est. known | Cost | Time |")
    out.append("|---|---|---|---|---|---|---|---|")
    for r in runs:
        c = r.checks[-1]
        rounds = " → ".join(f"{x.est_new:.0f}" for x in r.checks)
        known = 1 - c.est_new / max(c.tokens, 1)
        out.append(f"| {r.model} | {len(r.checks)} | {c.chars} | {rounds} | {len(c.unknown)} | "
                   f"{known:.1%} | ${r.cost:.4f} | {r.seconds:.0f}s |")
    for r in runs:
        c = r.checks[-1]
        out += ["", f"## {r.model}", "", r.passage, "",
                "**Words you may not know:** " + ("、".join(w for w, _ in c.unknown) or "none"),
                "",
                "**Returning words used:** " + ("、".join(c.returning_found) or "none")
                + (f" (missing: {'、'.join(c.returning_missing)})" if c.returning_missing else "")]
    return "\n".join(out) + "\n"


def main() -> int:
    global MIN_CHARS, MAX_CHARS, NEW_WORDS
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", required=True)
    ap.add_argument("--profile", required=True)
    ap.add_argument("--saved", required=True, help="saved words separated by |")
    ap.add_argument("--returning", nargs="*", default=None)
    ap.add_argument("--names", default=None, help="story-bible names, one per line")
    # Sonnet chosen on 2026-12-14: Haiku translated classical phrases word for word.
    ap.add_argument("--models", nargs="+", default=["claude-sonnet-5-5"])
    ap.add_argument("--out", required=True)
    ap.add_argument("--minutes", type=int, choices=sorted(READING_TIME), default=3,
                    help="reading time the reader picked")
    ap.add_argument("--new-words", type=int, default=NEW_WORDS,
                    help="new words allowed per episode")
    ap.add_argument("--chars", nargs=2, type=int, metavar=("MIN", "MAX"), default=None,
                    help="override the length in Chinese characters")
    args = ap.parse_args()

    MIN_CHARS, MAX_CHARS = args.chars or READING_TIME[args.minutes]
    NEW_WORDS = args.new_words
    jieba.setLogLevel(60)
    saved = {w for w in Path(args.saved).read_text().strip().split("|") if w}
    names = set(Path(args.names).read_text().split()) if args.names else set()
    lex = Lexicon(saved, names)
    source = Path(args.source).read_text()
    profile = Path(args.profile).read_text()
    returning = args.returning or []

    from dotenv import load_dotenv
    load_dotenv(BACKEND / ".env")
    client = anthropic.Anthropic(api_key=os.environ["ANTHROPIC_API_KEY"], max_retries=2, timeout=300)

    runs = []
    for model in args.models:
        print(f"→ {model}", file=sys.stderr)
        run = generate(client, model, profile, source, returning, lex)
        c = run.checks[-1]
        print(f"  rounds={len(run.checks)} chars={c.chars} est_new={c.est_new:.1f} checker_list={len(c.unknown)} "
              f"cost=${run.cost:.4f} time={run.seconds:.0f}s", file=sys.stderr)
        runs.append(run)

    Path(args.out).write_text(report(runs, returning))
    print(json.dumps({"out": args.out}), file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
