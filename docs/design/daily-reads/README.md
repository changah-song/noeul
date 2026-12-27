# Daily reads redesign: mock-ups and handoff

Design work only. No app code has been changed. State as of 2026-12-28.

## Where it stands

The chosen direction is **canvas D**: the two daily reads live in the book
carousel on Home, with no new tab. **The next step is for Paul to pick a cover
look.** The recommendation is look 2, "Old and new", with "One big character"
second. He has not picked yet, and his last note was that he wanted more ideas
for the cover, while liking the title, excerpt and everything else on it.

`covers.png` shows the six looks side by side. `boards.png` shows every screen.

| Board file in `out/D/project` | Look |
| --- | --- |
| `Main` | 1. Paper page, with a logo |
| `OldNew` | 2. Classic in vertical text on cream paper, article as a modern page |
| `Character` | 3. One big character from the title |
| `Calendar` | 4. Tear-off calendar |
| `Picture` | 5. Small scene in the shapes of the app's pattern covers |
| `Postcard` | 6. Postcard: logo as stamp, date as postmark |

`Ready`, `Article`, `Book`, `Earlier`, `First`, `CheckIntro`, `CheckWord` and
`CheckResult` are the other states. They still use look 1 and should be redrawn
in whichever look is picked.

## Decided by Paul

- No new Daily tab: "less is more". The reads give the carousel a purpose.
- The reads must not look like ordinary books.
- His book is in the centre, the retold classic on the left, the article on the
  right.
- A read's dot is red until it has been read.
- Each read has a logo on its cover.
- Mock-ups match the app's existing look; changes stay concrete and quiet.

## Proposed, not confirmed

- Dots turn grey once read, and both titles sit beside the dots, because only a
  strip of each side cover shows.
- The logos are a red square seal (西游 or 三国) and a dark round one (百科). The
  article's is top left, because its right side is off screen at rest.
- Earlier reads are a shelf further down Home.
- No reading quota to unlock the feature. A reader with no level does the
  existing word check (`WordCheckModal`) on their first Read instead.

## Before building it in the app

- `Lexicon.p_known` in `backend/adapted_reading.py` treats nearly all HSK 1-5
  words as known for every reader. It must use the reader's own level before
  the feature opens to more people.
- All 77 classic scenes need a title and teaser, and each day needs a default
  article topic, so a cover can be shown before the text is written.
- `KEEP_READINGS = 30` in `frontend/services/adaptedReadings.js` is about 15
  days of history; raise it for the shelf.
- Decide what sits in the centre when the reader has no book.

The code this replaces is `frontend/components/Home/DailyReadsSection.js` and
the featured carousel in `frontend/screens/Home.js`.

## The canvases

They are private to Paul's claude.ai account.

- D, current: https://claude.ai/artifact/Hwpvec2sRhFaDAauXn4VHc
- A, two rows on Home: https://claude.ai/artifact/7DDGypHZjSL9e48Hyu52s2
- B, Daily tab with two cards: https://claude.ai/artifact/FrRWbbx574Cd69aNzpHLVb
- C, Daily tab by day: https://claude.ai/artifact/9HNG2qbBLC665huxZRmXpE

`out/<letter>/project` holds the files each canvas is made of. The `.dc.html`
files need the canvas to run, so open the links or the PNGs to look at them.

## Changing canvas D

Edit `gen/build.py` (layout, covers, boards) or `gen/logic.js` (sample text,
behaviour), then from `gen/`:

```bash
python3 build.py && node flow.js
```

This rewrites `out/D` and clicks through the Home boards; it should print
`failures 0`. `node shot.js D` renders every board to `D.png` and
`sh covers.sh` renders the six looks to `K.png`. Both use Chrome at its macOS
path. A, B and C are kept as output only; `build.py` no longer makes them.

To update the live canvas, first compare its files with `out/D/project` in case
Paul edited it by hand, then send the changed files to the same artifact.
