import { isSpoken, pauseAfter, speechPieces, weighWords } from '../speechPieces';

const rebuilt = (text, pieces) => pieces.every((piece) => text.startsWith(piece.text, piece.start));

describe('speechPieces', () => {
  it('leaves an ordinary sentence whole', () => {
    const text = 'Alice was beginning to get very tired of sitting by her sister on the bank.';
    expect(speechPieces(text)).toEqual([{ start: 0, text, words: [] }]);
  });

  it('has nothing to say for a line with no words', () => {
    expect(speechPieces('* * *')).toEqual([]);
    expect(speechPieces('—')).toEqual([]);
    expect(isSpoken('3')).toBe(true);
  });

  it('cuts a very long Chinese sentence at its clauses, losing nothing', () => {
    const text = `${'我冒了严寒，回到相隔二千余里，别了二十余年的故乡去，'.repeat(8)}完。`;
    const pieces = speechPieces(text, { language: 'zh' });
    expect(pieces.length).toBeGreaterThan(2);
    pieces.forEach((piece) => expect(piece.text.length).toBeLessThanOrEqual(80));
    pieces.slice(0, -1).forEach((piece) => expect(piece.text).toMatch(/，$/));
    expect(pieces.map((piece) => piece.text).join('')).toBe(text);
    expect(rebuilt(text, pieces)).toBe(true);
  });

  it('prefers the end of a sentence, and knows where each piece starts', () => {
    const text = `${'a word, '.repeat(25)}the end. ${'another word, '.repeat(20)}`;
    const pieces = speechPieces(text);
    expect(pieces[0].text).toMatch(/the end\.$/);
    expect(rebuilt(text, pieces)).toBe(true);
  });

  it('cuts text with no breaks at all, never inside a character', () => {
    const text = '𠀀'.repeat(100);
    const pieces = speechPieces(text, { language: 'zh' });
    expect(pieces.map((piece) => piece.text).join('')).toBe(text);
    pieces.forEach((piece) => expect(piece.text).not.toMatch(/^[\uDC00-\uDFFF]/));
  });

  it('gives an untimed engine each word, placed in the whole text', () => {
    const text = '  "Oh dear," she said.';
    const [piece] = speechPieces(text, { timed: false });
    expect(piece.words.map(([start, end]) => text.slice(start, end))).toEqual(['"Oh', 'dear,"', 'she', 'said.']);
  });
});

describe('weighWords', () => {
  it('gives longer words longer and rests at a comma', () => {
    const [to, conversation, and] = weighWords('to conversation, and');
    expect(conversation[3] - conversation[2]).toBeGreaterThan(to[3] - to[2]);
    expect(conversation[2]).toBe(to[3]);
    expect(and[2]).toBeGreaterThan(conversation[3]);
  });
});

describe('pauseAfter', () => {
  it('rests after a sentence, hardly at all after a word', () => {
    expect(pauseAfter('She left.”')).toBeGreaterThan(200);
    expect(pauseAfter('날이었다.')).toBeGreaterThan(200);
    expect(pauseAfter('사과')).toBeLessThan(100);
  });
});
