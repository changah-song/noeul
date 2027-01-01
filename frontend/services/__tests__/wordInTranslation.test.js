jest.mock('../api/client', () => ({ api: { post: jest.fn() } }));
jest.mock('../api/googleTranslate', () => ({
  normalizeTranslationLanguageCode: (code, fallback) => code || fallback,
}));

const { api } = require('../api/client');
const {
  findWordInTranslation,
  markedRuns,
  rangesOfPieces,
  wordStartInSentence,
} = require('../wordInTranslation');

const LIGHT = 'He went into the room and turned the light off.';
const at = (text, piece, from = 0) => {
  const start = text.indexOf(piece, from);
  return [start, start + piece.length];
};

describe('wordStartInSentence', () => {
  const sentence = 'the best of times, the worst of times';
  it('takes the nearer of two', () => {
    expect(wordStartInSentence(sentence, 'times', 14)).toBe(12);
    expect(wordStartInSentence(sentence, 'times', 33)).toBe(32);
  });
  it('has no place for a repeated word without a hint, or a missing one', () => {
    expect(wordStartInSentence(sentence, 'times')).toBe(-1);
    expect(wordStartInSentence(sentence, 'best')).toBe(4);
    expect(wordStartInSentence(sentence, 'gone', 3)).toBe(-1);
  });
});

describe('rangesOfPieces', () => {
  it('keeps pieces that are apart, joins ones that are not, in reading order', () => {
    expect(rangesOfPieces(LIGHT, [{ text: 'off', occurrence: 1 }, { text: 'turned', occurrence: 1 }]))
      .toEqual([at(LIGHT, 'turned'), at(LIGHT, 'off')]);
    expect(rangesOfPieces(LIGHT, [{ text: 'the' , occurrence: 2 }, { text: 'light', occurrence: 1 }]))
      .toEqual([at(LIGHT, 'the light')]);
  });
  it('finds the meant occurrence and drops what is not there', () => {
    const text = 'When he smiled, she smiled too.';
    expect(rangesOfPieces(text, [{ text: 'smiled', occurrence: 2 }])).toEqual([at(text, 'smiled', 12)]);
    expect(rangesOfPieces(text, [{ text: 'smiled', occurrence: 3 }, { text: 'laughed', occurrence: 1 }])).toEqual([]);
  });
});

it('markedRuns cuts the text without losing any of it', () => {
  const runs = markedRuns(LIGHT, [at(LIGHT, 'turned'), at(LIGHT, 'off')]);
  expect(runs.filter((run) => run.marked).map((run) => run.text)).toEqual(['turned', 'off']);
  expect(runs.map((run) => run.text).join('')).toBe(LIGHT);
  expect(markedRuns('', [])).toEqual([]);
});

describe('findWordInTranslation', () => {
  const ask = (extra = {}) => findWordInTranslation({
    sentence: '불을 껐다.', word: '껐다', near: 3, translation: LIGHT, source: 'ko', target: 'en', ...extra,
  });
  beforeEach(() => {
    api.post.mockReset();
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  it('does not keep a failure, and asks once after an answer', async () => {
    api.post.mockRejectedValueOnce(new Error('offline'));
    expect(await ask()).toEqual([]);
    api.post.mockResolvedValueOnce({ data: { pieces: null } });
    expect(await ask()).toEqual([]);
    api.post.mockResolvedValueOnce({ data: { pieces: [{ text: 'turned', occurrence: 1 }] } });
    expect(await ask()).toEqual([at(LIGHT, 'turned')]);
    expect(await ask()).toEqual([at(LIGHT, 'turned')]);
    expect(api.post).toHaveBeenCalledTimes(3);
    expect(api.post.mock.calls[0][1]).toMatchObject({ word: '껐다', start: 3 });
  });

  it('asks nothing when there is nothing to match', async () => {
    expect(await ask({ word: '켰다' })).toEqual([]);
    expect(await ask({ target: 'ko' })).toEqual([]);
    expect(api.post).not.toHaveBeenCalled();
  });
});
