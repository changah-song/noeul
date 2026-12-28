# Redesign, December 2026

Mockups, research and the scripts that draw them. Nothing here is wired into
the app.

## Where it stands

Round 1 showed four directions copied from proven apps. The owner picked parts
of two of them, and round 2 combines those with three new things: a daily
classic, a daily article and a full Songs tab. **Round 2 is waiting for the
owner's reaction.**

- Round 2 canvas: https://claude.ai/artifact/JNfrQq3WCDy11c4RVLyixd
- Round 1 canvas and research: https://claude.ai/artifact/Vfqg6FaQJ5bc5HWabUe4rr

Stills of every screen are in `round-1/`, `round-2/` and `research/`.

## Pick up here

1. Ask which Home to build: the carousel (`round-2/1-home.jpg`, first three
   screens) or everything at once (the fourth). The carousel is recommended,
   opening on whatever hasn't been read today.
2. Build that choice as a clickable prototype before any app code.
3. Then move it into the app in stages, on iPhone and Android together.

## What the owner said about round 1

Liked:
- A's Home: the background follows the cover, name on the left, streak on the
  right, clean layout.
- The lowercase "noeul", and B's focus on books with the level shown.
- B's reader: simple, quiet translation, a Save button that stands out.
- B's Learn list, with four small bars for how well a word is known.
- The highlighted band behind the current lyric.
- Four tabs at the bottom. A pill-shaped bar is fine.

Disliked:
- A very large selected word, and loud coloured panels.
- Patterns anywhere except on covers ("useless"), and oversized cards.
- Word bubbles, black gradients, B's red ("meh"), and C's reader and Learn.

Unsure: the week-of-reading circles are okay, not a favourite. Larger pinyin may
help, because it is hard to read.

## Rules round 2 follows

- Colour belongs to the content: covers, the Home block, the selected word and
  the Save button. Everything else is black on white.
- No cream pages and no Fraunces. That pairing is why the current look reads as
  generic: of the 64 solid colours in the theme, 56 are grey, ink or off-white.
- Every control in today's app keeps a place. Songs and the profile move to the
  bottom bar.

## New features in the mockups

**Daily classic.** Three classics per language, one three-minute part a day at
about 98% known words. Each part ends with "Which were new to you?", and saved
words return in later parts.

- Already built for Chinese, for allowlisted accounts only:
  `backend/adapted_reading.py`, `frontend/services/adaptedReadings.js` and
  `frontend/components/Home/DailyReadsSection.js`.
- 西游记 and 三国演义 are in `backend/data/classics`.
- The rest are suggestions, not decisions: 聊斋志异, 춘향전, Sherlock Holmes,
  Treasure Island and Frankenstein. 홍길동전 and 구운몽 came from the owner.

**Daily article.** The same length and level, on topics the reader chooses.

**Songs tab.** One tap plays all liked songs or any single one, and every song
shows its level. Limits, checked on 28 December 2026:

- YouTube [forbids background play](https://developers.google.com/youtube/terms/developer-policies-guide)
  and [covering the player](https://developers.google.com/youtube/terms/required-minimum-functionality),
  so the video stays on screen while a song plays.
- Spotify sign-in is [capped at five users](https://developer.spotify.com/documentation/web-api/concepts/access-tiers)
  without a registered, approved business. The mockup reads screenshots of a
  liked-songs list instead.
- Public and unlisted YouTube playlists
  [can be read without signing in](https://developers.google.com/youtube/v3/docs/playlistItems/list).
- Apple Music's rules have not been checked.

Song names, lyrics, word counts and song counts in the mockups are made up.

## Redrawing

From the repo root, on macOS with Google Chrome:

    python3 design/redesign-2026-12/draw.py            # everything
    python3 design/redesign-2026-12/draw.py round-2    # one folder

This also writes one file per screen to `project/`, which git ignores. Those are
the files the canvases hold under `project/`. On the round 2 canvas, `HomeBook`
is named `Main`. Read a canvas's files again before changing it, in case it was
edited by hand.

The research page's "Why Noeul reads as generic" board is not included as a
still, because it uses an app screenshot that isn't in the repo.
