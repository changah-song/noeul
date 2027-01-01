// What the app sends the server to write an article: the Korean reader's level
// is a number, the Chinese reader's a label.
const mockPost = jest.fn(async () => ({ data: { reading: { text: '글' } } }));
jest.mock('../api/client', () => ({ api: { post: (...args) => mockPost(...args) } }));
const { generateAdaptedArticle } = require('../api/adaptedReading');

const body = () => mockPost.mock.lastCall[1];

it('sends a Korean level and its words', async () => {
  await generateAdaptedArticle({ topic: '김치', language: 'ko', minutes: 3, level: -1.2, knownWords: 700 });
  expect(body()).toMatchObject({ topic: '김치', language: 'ko', level: -1.2, known_words: 700, level_label: '' });
});

it('leaves the number out for Chinese, and when there is no level yet', async () => {
  await generateAdaptedArticle({ topic: '茶', language: 'zh', minutes: 3, levelLabel: 'HSK 5' });
  expect(body().level_label).toBe('HSK 5');
  expect(body()).not.toHaveProperty('level');
  await generateAdaptedArticle({ topic: '김치', language: 'ko', minutes: 3, knownWords: 0 });
  expect(body()).not.toHaveProperty('level');
  expect(body()).not.toHaveProperty('known_words');
});
