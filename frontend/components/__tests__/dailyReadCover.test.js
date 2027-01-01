import React from 'react';
import { Image, Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';

// Covers of the daily reads, and the finished reads in Profile.

jest.mock('@expo/vector-icons', () => ({ Feather: () => null }), { virtual: true });
jest.mock('../../hooks/useTranslation', () => ({
  useTranslation: () => ({
    t: (key, values) => (values?.episode ? `${key} ${values.episode}` : key),
    language: 'en',
  }),
}));
jest.mock('../../hooks/useNavigationButtonsInset', () => ({ useNavigationButtonsInset: () => 0 }));
jest.mock('../../assets/data/classics-art', () => ({ __esModule: true, default: { sea: 7 } }));
jest.mock('../../assets/data/public-domain/catalogI18n', () => ({ getPublicDomainBookCopy: () => null }));
jest.mock('../../services/publicLibraryService', () => ({ bundledCoverToShow: () => null, libraryCoverFor: () => null }));
jest.mock('../../services/adaptedReadings', () => ({
  pictureUrisOf: (cover) => [cover?.picture?.file, cover?.picture?.url].filter(Boolean),
}));

const DailyReadCover = require('../Home/DailyReadCover').default;
const Book3D = require('../Home/Book3D').default;
const FinishedReads = require('../shared/FinishedReads').default;
const { finishedReads } = require('../../services/finishedReads');

const mounted = [];
const render = async (element) => {
  let tree;
  await act(async () => { tree = renderer.create(element); });
  mounted.push(tree);
  return tree;
};
afterEach(() => act(async () => mounted.splice(0).forEach((tree) => tree.unmount())));
const textsOf = (tree) => tree.root.findAllByType(Text).map((node) => [].concat(node.props.children).join(''));
const ticks = (tree) => tree.root.findAll((node) => node.props.testID === 'daily-read-tick' && typeof node.type === 'string');

const ARTICLE = {
  kind: 'article', language: 'zh', day: '2027-01-02', title: '大熊猫', localTitle: '대왕판다', subtitle: '대나무를 먹는 곰.',
  picture: { file: 'file:///a.jpg', url: 'https://upload.wikimedia.org/a.jpg', width: 960, height: 640 },
};
const CLASSIC = {
  kind: 'classic', language: 'zh', episode: 11, title: '龙宫借宝', localTitle: '용궁에서 보물을 빌리다', subtitle: '바다 밑으로.',
  bookTitle: '西游记', bookLocalTitle: '서유기', art: 'sea', picture: null,
};

describe('DailyReadCover', () => {
  test('an article: the day, both titles and the line about it', async () => {
    const tree = await render(<DailyReadCover cover={ARTICLE} width={194} height={291} />);
    expect(textsOf(tree)).toEqual(['home.dailyReads.todaysArticle', 'Jan 2', '大熊猫', '대왕판다', '대나무를 먹는 곰.']);
    expect(ticks(tree)).toHaveLength(0);
  });

  test('a classic: its name on a slip, and the episode', async () => {
    const tree = await render(<DailyReadCover cover={CLASSIC} width={194} height={291} />);
    expect(textsOf(tree)).toEqual([
      '西', '游', '记', '서유기 · home.dailyReads.episodeShort 11', '龙宫借宝', '용궁에서 보물을 빌리다', '바다 밑으로.',
    ]);
    expect(tree.root.findAllByType(Image)[0].props.source).toBe(7);
  });

  test('a finished one is ticked', async () => {
    const tree = await render(<DailyReadCover cover={CLASSIC} width={194} height={291} done />);
    expect(ticks(tree)).toHaveLength(1);
  });

  test('a picture that will not load: the one on Wikimedia, then the title\'s first letter', async () => {
    const tree = await render(<DailyReadCover cover={ARTICLE} width={194} height={291} />);
    const source = () => tree.root.findAllByType(Image)[0]?.props.source.uri;
    expect(source()).toBe('file:///a.jpg');
    await act(async () => tree.root.findAllByType(Image)[0].props.onError());
    expect(source()).toBe('https://upload.wikimedia.org/a.jpg');
    await act(async () => tree.root.findAllByType(Image)[0].props.onError());
    expect(source()).toBeUndefined();
    expect(textsOf(tree)).toContain('大');
  });
});

describe('finished reads', () => {
  const BOOKS = [
    { uri: 'b1', title: 'Old book', author: 'A', language: 'zh', progress: 1, lastOpenedAt: '2026-11-01T00:00:00Z' },
    { uri: 'b2', title: 'Half read', language: 'zh', progress: 0.5 },
    { uri: 'b3', title: '한국 책', language: 'ko', finishedAt: '2027-01-01T00:00:00Z' },
    { uri: 'adapted:1', title: '大熊猫', language: 'zh', adaptedReading: true, adaptedKind: 'article', dailyRead: ARTICLE, finishedAt: '2027-01-02T00:00:00Z' },
    // Opened before covers were kept.
    { uri: 'adapted:2', title: '美猴王', author: '西游记 · 1', language: 'zh', adaptedReading: true, adaptedKind: 'classic', finishedAt: '2026-12-15T00:00:00Z' },
  ];

  test('only this language\'s, latest first, daily reads included', () => {
    const items = finishedReads(BOOKS, 'zh');
    expect(items.map((item) => [item.uri, item.kind])).toEqual([['adapted:1', 'article'], ['adapted:2', 'classic'], ['b1', 'book']]);
    expect(items[1].dailyRead.bookTitle).toBe('西游记');
    expect(finishedReads(undefined, 'zh')).toEqual([]);
  });

  test('the page shows one kind at a time and opens the one pressed', async () => {
    const onOpen = jest.fn();
    const tree = await render(<FinishedReads items={finishedReads(BOOKS, 'zh')} onOpen={onOpen} onClose={jest.fn()} />);
    const button = (label) => tree.root.findAll((node) => (
      typeof node.props.onPress === 'function' && String(node.props.accessibilityLabel).startsWith(label)
    ))[0];
    expect(button('Old book')).toBeTruthy();
    expect(tree.root.findAllByType(Book3D)).toHaveLength(1);
    await act(async () => button('finishedReads.articles').props.onPress());
    expect(button('Old book')).toBeUndefined();
    await act(async () => button('大熊猫').props.onPress());
    expect(onOpen.mock.calls[0][0].uri).toBe('adapted:1');
  });

  test('says what the page is for while it is empty', async () => {
    const tree = await render(<FinishedReads items={[]} onOpen={jest.fn()} onClose={jest.fn()} />);
    expect(textsOf(tree)).toContain('finishedReads.empty');
  });
});
