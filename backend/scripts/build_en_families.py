"""Build en_families.db: the prefixes, roots, suffixes and base words inside
English words, and the words that share each (inspect = in "into" + spect "look",
like respect and spectator; happiness = happy + ness, like unhappy).

A word is split in one of three ways, the first that fits:

1. By root, from data/en_roots.tsv, written by hand: in + spect.
2. By affix, when what is left is a word itself: un + happy, happy + ness.
   inspector is inspect + or, so it gets inspect's root too.
3. As a compound of two words: bed + room.

Spelling alone is wrong too often (corner is not corn + er), so the splits that
a word's own definition does not bear out were read through by hand, and the
wrong ones are in data/en_not_split.txt.

Meanings come from en_learner.db: a short English one, and the equivalents in
each interface language, so that most rows need no translation on the phone.

Usage (repeatable; needs opencc for Traditional Chinese):
    venv/bin/python scripts/build_en_families.py [--review]
"""
import argparse
import hashlib
import json
import re
import sqlite3
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

import opencc

BACKEND = Path(__file__).resolve().parents[1]
DATA = BACKEND / "data"
OUT = BACKEND.parent / "frontend/assets/data"
# Ungraded words at least this common are worth showing.
MIN_UNGRADED_ZIPF = 3.0
MAX_SENSE = 48
WORD = re.compile(r"[a-z]{2,}$")
VOWELS = set("aeiouy")
# Crude words and brands: not for a list of words to learn.
HIDDEN = set(
    "asshole badass jackass pornhub pornographic slutty slut pussy whore bitch bitchy boner hooker sucker shit bullshit fuck "
    "fucking fucker motherfucker cocky horny retarded poop pooping masturbation prostitute prostitution rapist raping "
    "facebook youtube youtuber firefox photoshop photoshopped playstation macbook wordpress microsoft buzzfeed soundcloud starbucks "
    "minecraft deadpool spiderman batman supergirl superman ironman crossfit porn sexy".split()
)
# The parts of speech an affix takes and makes: -er turns a verb into a noun.
SUFFIX_RULES = {
    "able": ({"verb"}, {"adjective"}), "age": ({"verb", "noun", "adjective"}, {"noun"}),
    "al1": ({"noun", "adjective"}, {"adjective"}), "al2": ({"verb"}, {"noun"}), "ance": ({"verb", "adjective"}, {"noun"}),
    "ant": ({"verb"}, {"adjective", "noun"}), "ary": ({"noun", "verb", "adjective"}, {"adjective", "noun"}),
    "ate": ({"noun", "adjective", "verb"}, {"verb", "adjective"}), "dom": ({"noun", "adjective"}, {"noun"}),
    "ed": ({"noun"}, {"adjective"}), "en": ({"adjective", "noun"}, {"verb", "adjective"}),
    "er": ({"verb", "noun"}, {"noun"}), "ess": ({"noun"}, {"noun"}), "ful": ({"noun", "verb"}, {"adjective"}),
    "hood": ({"noun", "adjective"}, {"noun"}), "ian": ({"noun"}, {"noun", "adjective"}),
    "ic": ({"noun"}, {"adjective"}), "ify": ({"noun", "adjective"}, {"verb"}),
    "ing": ({"verb"}, {"noun", "adjective"}), "ion": ({"verb"}, {"noun"}),
    "ish": ({"noun", "adjective"}, {"adjective"}), "ism": ({"noun", "adjective"}, {"noun"}),
    "ist": ({"noun", "adjective", "verb"}, {"noun"}), "ity": ({"adjective"}, {"noun"}),
    "ive": ({"verb", "noun"}, {"adjective", "noun"}), "ize": ({"noun", "adjective"}, {"verb"}),
    "less": ({"noun", "verb"}, {"adjective"}), "let": ({"noun"}, {"noun"}), "logy": ({"noun"}, {"noun"}),
    "ly": ({"adjective", "noun"}, {"adverb", "adjective"}), "ment": ({"verb"}, {"noun"}),
    "ness": ({"adjective"}, {"noun"}), "ous": ({"noun", "verb"}, {"adjective"}), "ship": ({"noun"}, {"noun"}),
    "some": ({"noun", "verb", "adjective"}, {"adjective"}), "th": ({"adjective", "verb"}, {"noun"}),
    "ure": ({"verb"}, {"noun"}), "ward": ({"noun", "preposition", "adverb", "adjective"}, {"adverb", "adjective"}),
    "wise": ({"noun", "adjective"}, {"adverb", "adjective"}), "y1": ({"noun", "verb"}, {"adjective"}), "y2": ({"noun", "verb", "adjective"}, {"noun"}),
}
# Of the prefixes, the ones put before whole words.
WORD_PREFIXES = {
    "anti", "auto", "bi", "co", "counter", "de", "dis", "en", "em", "ex", "extra", "fore", "im", "il", "ir", "in",
    "inter", "micro", "mid", "mis", "multi", "non", "out", "over", "post", "pre", "re", "semi", "sub", "super",
    "tele", "trans", "tri", "ultra", "un", "under", "up",
}
# Before a whole word, in- and dis- are nearly always "not".
PREFIX_SENSE = {"in": "in2", "im": "in2", "il": "in2", "ir": "in2", "dis": "dis2", "em": "en", "co": "com"}


def read_tsv(name):
    for line in (DATA / name).read_text(encoding="utf-8").splitlines():
        if line.strip() and not line.startswith("#"):
            yield line.split("\t")


def bare(name):
    return name.lstrip("~").rstrip("12")


def load_affixes():
    """Affixes by kind, name and meanings; and for each spelling, the affixes it can be."""
    parts, spellings = {}, {"prefix": defaultdict(list), "suffix": defaultdict(list)}
    for kind, forms, *meanings in read_tsv("en_affixes.tsv"):
        forms = forms.split(",")
        key = (kind, forms[0])
        parts[key] = {"forms": [bare(form) for form in forms], "meanings": meanings}
        for form in forms:
            spellings[kind][bare(form)].append(key)
    return parts, spellings


def shared_start(base, suffix):
    """The spellings a base takes before a suffix: happy, happi; write, writ; run, runn."""
    syllables = len(re.findall(r"[aeiouy]+", base))
    doubles = (
        len(base) > 2 and base[-1] not in VOWELS | set("wx") and base[-2] in VOWELS and base[-3] not in VOWELS
    )
    # rated is from rate: from rat it would be ratted.
    if not (doubles and syllables == 1 and suffix[0] in VOWELS):
        yield base
    if base.endswith("e"):
        yield base[:-1]
    if base.endswith("y") and base[-2:-1] not in VOWELS:
        yield base[:-1] + "i"
    if doubles and suffix[0] in VOWELS:
        yield base + base[-1]
    if base.endswith("le"):
        yield base[:-2] + "il"


class Words:
    def __init__(self):
        conn = sqlite3.connect(f"file:{BACKEND / 'en_learner.db'}?mode=ro", uri=True)
        levels_conn = sqlite3.connect(f"file:{BACKEND / 'proficiency_levels.db'}?mode=ro", uri=True)
        self.zipf = dict(conn.execute("SELECT word, zipf FROM en_words"))
        self.levels = {}
        for word, rank in levels_conn.execute(
            "SELECT word, MIN(level_rank) FROM english_cefr GROUP BY word "
            "UNION ALL SELECT word, level_rank FROM english_cefr_fallback"
        ):
            self.levels.setdefault(word.lower(), rank)
        self.pos, self.senses, self.first, self.main_pos = defaultdict(set), {}, {}, {}
        for word, entry_no, pos, senses in conn.execute(
            "SELECT word, entry_no, pos, senses FROM en_entries ORDER BY word, entry_no"
        ):
            self.pos[word].add(pos)
            self.main_pos.setdefault(word, pos)
            self.senses.setdefault(word, []).extend(json.loads(senses))
            self.first.setdefault(word, json.loads(senses))
        self.aliases = dict(conn.execute("SELECT word, target FROM en_aliases"))
        self.equivalents = defaultdict(dict)
        for language, word, words in conn.execute(
            "SELECT interface_language, word, words FROM en_equivalents WHERE entry_no = 1"
        ):
            self.equivalents[word][language] = re.sub(r"^[A-Z][a-z]+: ", "", ", ".join(json.loads(words)[:2])).replace("\u0301", "")
        conn.close()
        levels_conn.close()

    def is_listed(self, word):
        return (
            bool(WORD.match(word)) and word in self.senses and self.main_pos[word] not in {"name", "phrase"}
            and (word in self.levels or self.zipf.get(word, 0) >= MIN_UNGRADED_ZIPF)
        )

    def is_rare(self, word):
        """Too rare to list under other words, but a reader may tap it: fireside, inferiority."""
        return (
            bool(WORD.match(word)) and word in self.senses and self.main_pos[word] not in {"name", "phrase"}
            and not self.is_listed(word)
        )

    def difficulty(self, word):
        """0 easiest, 1 hardest. The table calls everyday words it lacks C2, so there frequency decides."""
        zipf = min(max(self.zipf.get(word, 2), 2), 7)
        level = self.levels.get(word, 6)
        if level >= 6:
            return round(min(max((6.2 - zipf) / 3.2, 0), 1), 3)
        return round((level - 1 + (7 - zipf) / 5) / 6, 3)

    def definition(self, word):
        sense = re.sub(r"\s*\([^)]*\)\s*", " ", self.senses[word][0].split(";")[0])
        sense = re.sub(r"\s+([.,:!?])", r"\1", re.sub(r"\s+", " ", sense)).strip(" .,:")
        if len(sense) > MAX_SENSE:
            cut = sense[:MAX_SENSE]
            at = cut.rfind(",") if cut.rfind(",") > 16 else cut.rfind(" ")
            sense = cut[:at].rstrip(" ,") + "…"
        return sense


def load_roots(words, spellings):
    """{word: [(kind, name, piece), ...]} from data/en_roots.tsv, and the roots' meanings."""
    roots, splits, unsplit, problems = {}, {}, set(), []
    for forms, *meanings, listed in read_tsv("en_roots.tsv"):
        forms = forms.split(",")
        name = forms[0]
        key = ("root", name + "".join("'" for other in roots if other[1].rstrip("'") == name))
        roots[key] = {"forms": forms, "meanings": meanings}
        for item in listed.split():
            word, _, given = item.partition("=")
            if given == "x":
                unsplit.add(word)
                continue
            pieces = given.split("+") if given else None
            split = label(word, pieces, key, forms, spellings) if pieces else guess(word, key, forms, spellings)
            if split is None:
                problems.append(item)
                continue
            splits.setdefault(word, []).append((key, split))
    merged = {}
    for word, found in splits.items():
        # A word listed under two roots has the same pieces under each.
        first = found[0][1]
        named = {index: part for _, split in found for index, part in enumerate(split) if part[0] == "root"}
        if any([p[2] for p in split] != [p[2] for p in first] for _, split in found):
            problems.append(f"{word}: split two ways")
        split = [named.get(index, part) for index, part in enumerate(first)]
        at = [index for index, part in enumerate(split) if part[0] == "root"]
        # Between two roots is only a linking letter: the o of photograph.
        merged[word] = [
            (None, None, part[2]) if part[0] != "root" and at[0] < index < at[-1]
            else fitting(words, word, part, is_last=index == len(split) - 1)
            for index, part in enumerate(split)
        ]
    return roots, merged, unsplit - merged.keys(), problems


def fitting(words, word, part, is_last):
    """A last piece is a suffix only if it makes this kind of word: the -ate of senate does not."""
    kind, name, piece = part
    if kind != "suffix" or not is_last:
        return part
    # removal is the act of removing; animal is no act.
    acts = any("verb" in words.pos.get(word[:-2] + ending, ()) for ending in ("", "e"))
    for candidate in (name, {"al1": "al2" if acts else None, "y1": "y2"}.get(name)):
        if words.main_pos.get(word) in SUFFIX_RULES.get(candidate, ((), ()))[1]:
            return kind, candidate, piece
    return None, None, piece


def label(word, pieces, key, forms, spellings):
    """Name the pieces of a split given by hand. A piece that is nothing known stays nameless."""
    if "".join(bare(piece) for piece in pieces) != word:
        return None
    at = next((i for i, piece in enumerate(pieces) if piece in forms), None)
    if at is None:
        # respire drops a letter: ex + pir. Then the root is the longest piece.
        at = max(range(len(pieces)), key=lambda i: len(pieces[i]))
    named = []
    for index, piece in enumerate(pieces):
        kind = "prefix" if index < at else "suffix"
        # A vowel inside only links: the o of metropolitan. At the start it is a- "to" or e- "out".
        if piece.startswith("~") or (kind == "prefix" and index and len(piece) == 1):
            named.append((None, None, bare(piece)))
            continue
        found = spellings[kind].get(bare(piece), [])
        if index == at:
            named.append((*key, piece))
        elif piece != bare(piece):
            named.append((kind, next(name for _, name in found if name == piece or name[-1] == piece[-1]), bare(piece)))
        else:
            named.append((kind, found[0][1], piece) if found else (None, None, piece))
    return named


def guess(word, key, forms, spellings):
    """Split a word at the root when what is before and after are affixes."""
    best = None
    for form in sorted(forms, key=len, reverse=True):
        for match in re.finditer(form, word):
            before, after = word[:match.start()], word[match.end():]
            if before and before not in spellings["prefix"]:
                continue
            named = [(*spellings["prefix"][before][0], before)] if before else []
            named.append((*key, form))
            if after:
                found = spellings["suffix"].get(after)
                named.append((*found[0], after) if found else (None, None, after))
            unnamed = len(after) if after and after not in spellings["suffix"] else 0
            if best is None or unnamed < best[0]:
                best = (unnamed, named)
        if best:
            break
    return best and best[1]


class Splitter:
    def __init__(self, words, affixes, spellings, by_root, not_split, sense):
        self.sense = sense
        self.words, self.affixes, self.spellings = words, affixes, spellings
        self.by_root, self.not_split = by_root, not_split
        self.listed = {word for word in words.zipf.keys() | words.levels.keys() if words.is_listed(word)}
        self.listed |= {word for word in by_root if word in words.senses}
        self.cache, self.review, self.borne = {}, [], []

    def bases(self, word):
        """(affix kind, affix name, piece, base) for every way to take one affix off."""
        for form, keys in self.spellings["suffix"].items():
            # action is act + ion: the longer -tion is for roots.
            if not word.endswith(form) or len(word) - len(form) < 2 or form in {"tion", "sion", "ition"}:
                continue
            stem = word[:-len(form)]
            guesses = [stem, stem + "e", stem + "y", stem[:-1] + "y", stem[:-1], stem + "le", stem[:-2] + "le"]
            for base in guesses:
                if len(base) > 2 and base in self.listed and base != word:
                    names = [name for _, name in keys if name in SUFFIX_RULES
                             and self.words.pos[base] & SUFFIX_RULES[name][0]
                             and self.words.pos[word] & SUFFIX_RULES[name][1]]
                    # Of the two -y and the two -al, the one for the word's main use.
                    name = max(names, key=lambda n: self.words.main_pos[word] in SUFFIX_RULES[n][1], default=None)
                    # blurry is blur + y, not blur + ry, and fatty is fat + y.
                    if not name or (form in {"ry", "ty"} and base.endswith(form[0])):
                        continue
                    joined = {start + form for start in shared_start(base, form)}
                    if form[0] == "i" and base.endswith("y"):
                        joined.add(base[:-1] + form)
                    if name == "ly" and base.endswith("le"):
                        joined.add(base[:-1] + "y")
                    if word in joined:
                        yield "suffix", name, form, base
                        break
        for form in WORD_PREFIXES:
            base = word[len(form):]
            if word.startswith(form) and len(base) > 2 and base in self.listed:
                name = self.sense.get(word) or PREFIX_SENSE.get(form, form)
                if ("prefix", name) not in self.affixes:
                    name = self.spellings["prefix"][form][0][1]
                yield "prefix", name, form, base

    def compound(self, word):
        for cut in range(3, len(word) - 2):
            left, right = word[:cut], word[cut:]
            if left in self.listed and right in self.listed and min(self.words.zipf.get(x, 0) for x in (left, right)) >= 4:
                yield left, right

    def bears_out(self, word, *bases):
        text = " ".join(self.words.first.get(word, [])).lower()
        found = set(re.findall(r"[a-z]+", text))
        return all(any(token[:max(4, len(base) - 1)] == base[:max(4, len(base) - 1)] for token in found) for base in bases)

    def split(self, word):
        if word not in self.cache:
            self.cache[word] = None
            self.cache[word] = self.find(word)
        return self.cache[word]

    def find(self, word):
        if word in self.by_root:
            return self.by_root[word]
        whole = [("base", word, word)]
        refused = self.not_split.get(word, set())
        if "*" in refused:
            return whole
        options = [option for option in self.bases(word) if option[3] not in refused]
        if options:
            # The longest base is the last step of how the word was made, and a suffix comes off first.
            kind, name, piece, base = max(
                options, key=lambda o: (self.bears_out(word, o[3]), len(o[3]), o[0] == "suffix", len(o[2]))
            )
            if not self.bears_out(word, base):
                self.review.append((kind, name, word, base))
            else:
                self.borne.append((kind, name, word, base))
            inner = self.split(base) or [("base", base, base)]
            # A base that is a compound or has its own root keeps those parts.
            affix = (kind, name, piece)
            return [affix, *inner] if kind == "prefix" else [*inner, affix]
        for left, right in self.compound(word):
            if f"{left}+{right}" in refused:
                continue
            if not self.bears_out(word, left, right):
                self.review.append(("compound", "", word, f"{left}+{right}"))
            return [("base", left, left), ("base", right, right)]
        return whole


def load_not_split():
    """{word: bases it is not from, "*" for all}, and {word: the prefix it has}."""
    refused, sense = defaultdict(set), {}
    path = DATA / "en_not_split.txt"
    for line in path.read_text(encoding="utf-8").splitlines():
        for token in [] if line.startswith("#") else line.split():
            if ">" in token:
                word, _, sense[word] = token.partition(">")
                continue
            word, _, base = token.partition("=")
            refused[word].add(base or "*")
    return refused, sense


def build(review=False):
    words = Words()
    affixes, spellings = load_affixes()
    roots, by_root, unsplit, problems = load_roots(words, spellings)
    refused, sense = load_not_split()
    for word in unsplit:
        refused[word].add("*")
    splitter = Splitter(words, affixes, spellings, by_root, refused, sense)
    splits = {word: splitter.split(word) for word in sorted(splitter.listed)}
    rare = {word: splitter.split(word) for word in sorted(words.zipf) if word not in splits and words.is_rare(word)}
    splits |= {word: split for word, split in rare.items() if len(split) > 1}
    if review:
        return splitter, splits, problems, by_root, roots
    return words, {**affixes, **roots}, splits, splitter.listed


SCHEMA = """
    CREATE TABLE en_words (
        id INTEGER PRIMARY KEY, word TEXT NOT NULL UNIQUE, definition TEXT NOT NULL, difficulty REAL NOT NULL,
        is_inflected INTEGER NOT NULL  -- made with -ing or -ed: worth listing only after the rest
    );
    CREATE TABLE en_aliases (word TEXT PRIMARY KEY, target TEXT NOT NULL) WITHOUT ROWID;
    CREATE TABLE en_meanings (
        word_id INTEGER NOT NULL, language TEXT NOT NULL, text TEXT NOT NULL, PRIMARY KEY (word_id, language)
    ) WITHOUT ROWID;
    -- kind: root, base (a word of its own), prefix or suffix. A base has no meanings here but a word_id.
    CREATE TABLE en_parts (
        id INTEGER PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, word_id INTEGER,
        en TEXT, ko TEXT, zh TEXT, zh_hant TEXT
    );
    CREATE TABLE en_word_parts (
        part_id INTEGER NOT NULL, word_id INTEGER NOT NULL, position INTEGER NOT NULL,
        start INTEGER NOT NULL, length INTEGER NOT NULL,
        -- An affix's words: 0 put on a word (un + happy), 1 on a root (in + spect), 2 deeper inside, not listed.
        -- A rare word has 2 for all its parts: it shows them, and no other word lists it.
        depth INTEGER NOT NULL,
        -- The piece as it is written by itself, when the word has it otherwise: ible in possibly.
        piece TEXT, PRIMARY KEY (part_id, word_id, position)
    ) WITHOUT ROWID;
"""


def locate(word, split):
    """Where each piece is in the word. A base may be spelled otherwise there: happi in happiness."""
    places, at = [], 0
    for index, (kind, _, piece) in enumerate(split):
        if word.startswith(piece, at) and (index < len(split) - 1 or at + len(piece) == len(word)):
            end = at + len(piece)
        elif kind == "suffix" and word.endswith(piece):
            at, end = len(word) - len(piece), len(word)
        else:
            end = at
            while end < len(word) and end - at < len(piece) and word[end] == piece[end - at]:
                end += 1
        following = split[index + 1] if index + 1 < len(split) else None
        if following and not word.startswith(following[2], end) and word.startswith(following[2], end - 1) and end - at > 1:
            end -= 1  # urgent is urg + ent: the e is the suffix's.
        places.append((at, end - at))
        at = end
        if following and not word.startswith(following[2], at):
            # Skip the letter a suffix changed or doubled: the i of happiness, the second n of runner.
            at = next((i for i in range(at, min(at + 3, len(word))) if word.startswith(following[2][:2], i)), at)
    return places


def depth(split, position):
    kind = split[position][0]
    if kind in {"root", "base"}:
        return 0
    outermost = position == 0 if kind == "prefix" else position == len(split) - 1
    beside = split[position + 1 if kind == "prefix" else position - 1][0] if outermost else None
    return {"base": 0}.get(beside, 1) if outermost else 2


def write(db):
    words, named_parts, splits, listed = build()
    splits = {word: split for word, split in splits.items() if word not in HIDDEN}
    for word, split in splits.items():
        # A base may be hidden or unlisted: then it is only a piece.
        assert all(part[0] != "base" or part[1] in words.senses for part in split), word
    db.unlink(missing_ok=True)
    conn = sqlite3.connect(db)
    conn.executescript(SCHEMA)
    ranked = sorted(splits, key=lambda word: (words.difficulty(word), word))
    ids = {word: index for index, word in enumerate(ranked, 1)}
    conn.executemany("INSERT INTO en_words VALUES (?, ?, ?, ?, ?)", [
        (ids[word], word, words.definition(word), words.difficulty(word),
         int(splits[word][-1][0] == "suffix" and splits[word][-1][1] in {"ing", "ed"}))
        for word in ranked
    ])
    conn.executemany("INSERT INTO en_aliases VALUES (?, ?)", sorted(
        (word, target) for word, target in words.aliases.items() if target in ids and word not in ids))
    conn.executemany("INSERT INTO en_meanings VALUES (?, ?, ?)", sorted(
        (ids[word], language, text) for word in ranked for language, text in words.equivalents.get(word, {}).items() if text))
    traditional = opencc.OpenCC("s2t").convert
    part_ids, rows, links = {}, [], []
    for word in ranked:
        for position, ((kind, name, piece), (start, length)) in enumerate(zip(splits[word], locate(word, splits[word]))):
            # A piece can be gone altogether, as the -y of philosophy is in philosophical.
            if kind is None or not length or (kind == "base" and name not in ids):
                continue
            key = (kind, name)
            if key not in part_ids:
                part_ids[key] = len(part_ids) + 1
                if kind == "base":
                    rows.append((part_ids[key], kind, name, ids[name], None, None, None, None))
                else:
                    en, ko, zh = named_parts[key]["meanings"]
                    rows.append((part_ids[key], kind, bare(name.rstrip("'")), None, en, ko, zh, traditional(zh)))
            links.append((part_ids[key], ids[word], position, start, length,
                          depth(splits[word], position) if word in listed else 2,
                          None if word[start:start + length] == piece else piece))
    conn.executemany("INSERT INTO en_parts VALUES (?, ?, ?, ?, ?, ?, ?, ?)", rows)
    conn.executemany("INSERT INTO en_word_parts VALUES (?, ?, ?, ?, ?, ?, ?)", sorted(links, key=lambda link: link[:3]))
    conn.execute("CREATE INDEX idx_en_word_parts_word ON en_word_parts(word_id)")
    conn.commit()
    conn.execute("VACUUM")
    conn.close()
    return {"words": len(ranked), "parts": len(rows), "links": len(links),
            "split": sum(len(splits[word]) > 1 or splits[word][0][0] == "root" for word in ranked)}


def write_review(out):
    splitter, splits, problems, by_root, _ = build(review=True)
    print("problems", problems)
    print("roots not in the dictionary", [word for word in by_root if word not in splitter.listed])
    groups = defaultdict(list)
    for kind, name, word, base in splitter.review:
        groups[f"{kind} {name}"].append(f"{word}={base}")
    (out / "review.txt").write_text("\n".join(f"## {k} {len(v)}\n{' '.join(v)}" for k, v in sorted(groups.items())))
    (out / "borne.txt").write_text("\n".join(f"{k} {n} {w}={b}" for k, n, w, b in sorted(splitter.borne)))
    (out / "roots.txt").write_text("\n".join(
        f"{word} " + "+".join(f"{p}[{n or '?'}]" for _, n, p in split) for word, split in by_root.items()))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", type=Path, default=OUT / "en_families.db")
    parser.add_argument("--review", type=Path, help="only write the splits to read through into this folder")
    args = parser.parse_args()
    if args.review:
        write_review(args.review)
    else:
        counts = write(args.db)
        digest, size = hashlib.sha256(args.db.read_bytes()).hexdigest(), args.db.stat().st_size
        if args.db.resolve() == (OUT / "en_families.db").resolve():
            path = OUT / "en_families_manifest.json"
            # Phones copy the database again when content_version changes.
            path.write_text(json.dumps({
                "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "content_version": f"{digest}:{size}", "counts": counts,
                "built_by": "backend/scripts/build_en_families.py",
                "sources": "Wiktionary via kaikki.org (CC BY-SA 4.0), wordfreq; roots and affixes written for Noeul",
            }, indent=2) + "\n", encoding="utf-8")
        print(counts, f"{size / 1e6:.1f} MB")
