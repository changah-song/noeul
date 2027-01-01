// What a natural voice is asked to say, in one or more calls.
//
// An engine makes at most about 30 seconds of speech a call, so a very long
// sentence goes in pieces, cut where a reader would breathe. Nothing else is
// cut: a voice reads a sentence best when it sees all of it.

// Well under 30 seconds of speech: about 5 characters a second in Chinese, 9 in
// Korean and 15 in English.
const MAX_LENGTH = { zh: 80, ko: 140, en: 300 };

const SENTENCE_END = /[.!?。！？…]["'”’」』）)]*$/;
const CLAUSE_END = /[,;:，、；：—]["'”’」』）)]*$/;
const SPOKEN = /[\p{L}\p{N}]/u;

// Whether there is anything in the text to say aloud.
export const isSpoken = (text) => SPOKEN.test(String(text || ''));

// The best place to end a piece of `text` starting at `from`, at most `max` on:
// a sentence's end, else a clause's, else between words, else anywhere.
const cutAt = (text, from, max) => {
  const limit = from + max;
  if (text.length <= limit) return text.length;
  let clause = 0;
  let space = 0;
  // Not in the first third, which would leave a stub.
  for (let end = limit; end > from + max / 3; end -= 1) {
    const before = text.slice(Math.max(from, end - 4), end);
    const spaced = /\s/.test(text[end]) || /[。！？，、；：]/.test(before);
    if (spaced && SENTENCE_END.test(before)) return end;
    if (!clause && spaced && CLAUSE_END.test(before)) clause = end;
    if (!space && /\s/.test(text[end])) space = end;
  }
  let end = clause || space || limit;
  // Never between the two halves of one character.
  if (/[\uD800-\uDBFF]/.test(text[end - 1])) end -= 1;
  return end;
};

// Each word as [start, end, from, to]: where it is in the whole text, and its
// share of the time. For an engine that doesn't say when it reaches a word, a
// word takes as long as its letters do, and the voice rests at punctuation.
export const weighWords = (text, offset = 0) => {
  const words = [];
  let at = 0;
  for (const match of text.matchAll(/\S+/g)) {
    const word = match[0];
    let length = 1.5;
    for (const character of word) {
      // A digit is said as a word of its own.
      if (/\p{N}/u.test(character)) length += 3;
      else if (/\p{L}/u.test(character)) length += 1;
    }
    if (isSpoken(word)) {
      words.push([offset + match.index, offset + match.index + word.length, at, at + length]);
      at += length;
    }
    if (SENTENCE_END.test(word)) at += 8;
    else if (CLAUSE_END.test(word)) at += 4;
  }
  return words;
};

// [{ start, text, words }] for the native module; empty when there is nothing
// to say. `timed` is false for an engine that needs the words' shares.
export const speechPieces = (text, { language = 'en', timed = true } = {}) => {
  const max = MAX_LENGTH[language] || MAX_LENGTH.en;
  const pieces = [];
  for (let from = 0; from < text.length;) {
    const end = cutAt(text, from, max);
    const piece = text.slice(from, end);
    if (isSpoken(piece)) {
      const start = from + (piece.length - piece.trimStart().length);
      const spoken = piece.trim();
      pieces.push({ start, text: spoken, words: timed ? [] : weighWords(spoken, start) });
    }
    from = end;
  }
  return pieces;
};

// The rest before the next sentence. The voices end within a tenth of a second
// of the last word, which back to back sounds rushed.
export const pauseAfter = (text) => (SENTENCE_END.test(String(text || '').trim()) ? 280 : 80);
