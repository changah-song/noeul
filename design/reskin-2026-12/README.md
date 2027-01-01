# Re-skin mockups (December 2026)

Stills only; nothing here is wired into the app. The layout, covers and fonts
stay as they are today. What changes is the finish and the page behind them.

- `polish/`: three finishes of today's screens. `c-tint` was the one picked.
- `sky/`: that finish with the page as the sky outside, through the day, in
  light and dark. `6-by-book` takes the colour from the current book instead.

Open question: whether the colour follows the time of day or the book.

The palettes are in `sky/gen.py`. `bash sky/shot.sh` redraws the stills as PNGs
(macOS with Google Chrome).
