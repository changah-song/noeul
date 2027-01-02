import React from 'react';
import renderer, { act } from 'react-test-renderer';

jest.mock('../../hooks/useTranslation', () => ({
  useTranslation: () => ({ t: (key, params) => [key, params?.count ?? params?.character].filter(Boolean).join(':') }),
}));
jest.mock('../../contexts/AppContext', () => ({ useAppContext: () => ({ interfaceLanguage: 'en' }) }));
jest.mock('../../contexts/LocalOwnerContext', () => ({ useLocalOwner: () => ({ activeOwnerId: 'owner-1' }) }));
jest.mock('../../theme', () => ({
  serifForText: () => null,
  fontFamilies: {},
  spacing: { sm: 8, md: 12 },
  useTheme: () => ({ colors: new Proxy({}, { get: () => '#000000' }) }),
}));
jest.mock('../../services/wordFamilies', () => ({
  outlineWordParts: (language, { word, hanja }) => Array.from(language === 'zh' ? word : hanja)
    .map((character) => ({ character, title: character, note: '' })),
  fetchWordFamilies: jest.fn(),
}));

const { fetchWordFamilies } = require('../../services/wordFamilies');
const WordFamily = require('../Read/TopSection/WordFamily').default;

const entries = (...list) => list.map((hangul) => ({ word: hangul, note: '漢字', definition: 'd', sharedIndex: 0 }));
const PARTS = [
  { character: '共', title: '공', note: '共', meaning: 'together', known: [], fresh: entries('공통', '공동', '공존', '공용', '공유') },
  { character: '感', title: '감', note: '感', meaning: 'feel', known: entries('감기', '감사', '감동', '감정'), fresh: entries('감격', '감탄', '예감') },
];
const rows = (tree) => [...new Set(tree.root
  .findAll((node) => typeof node.props.testID === 'string' && node.props.testID.startsWith('family-word-'))
  .map((node) => node.props.testID.replace('family-word-', '')))];
const press = (tree, testID) => act(async () => {
  tree.root.findAllByProps({ testID })[0].props.onPress();
});
const isSelected = (tree, testID) => tree.root.findAllByProps({ testID })[0].props.accessibilityState.selected;
const render = async (props) => {
  let tree;
  await act(async () => {
    tree = renderer.create(<WordFamily language="ko" word="공감" hanja="共感" {...props} />);
  });
  return tree;
};

describe('WordFamily', () => {
  beforeEach(() => fetchWordFamilies.mockReset().mockResolvedValue({ parts: PARTS }));

  test('shows three known words and two new ones', async () => {
    const tree = await render();
    await press(tree, 'family-part-感');
    expect(rows(tree)).toEqual(['감기', '감사', '감동', '감격', '감탄']);
    expect(JSON.stringify(tree.toJSON())).toContain('family.knownWith:感');
    expect(JSON.stringify(tree.toJSON())).toContain('family.newWith:感');
    expect(JSON.stringify(tree.toJSON())).toContain('hanja.showMore:2');
  });

  test('show more lists the rest', async () => {
    const tree = await render();
    await press(tree, 'family-part-感');
    await press(tree, 'family-show-more');
    expect(rows(tree)).toHaveLength(7);
    expect(tree.root.findAllByProps({ testID: 'family-show-more' })).toHaveLength(0);
  });

  test('opens on the first part; with nothing known the new words get the room', async () => {
    const tree = await render();
    expect(isSelected(tree, 'family-part-共')).toBe(true);
    expect(isSelected(tree, 'family-part-感')).toBe(false);
    expect(rows(tree)).toEqual(['공통', '공동', '공존', '공용']);
    expect(JSON.stringify(tree.toJSON())).toContain('family.wordsWith:共');
  });

  test('the character tapped in the heading is the one that opens', async () => {
    const tree = await render({ request: { character: '感' } });
    expect(rows(tree)[0]).toBe('감기');
  });

  test('tapping a word opens it', async () => {
    const onWordPress = jest.fn();
    const tree = await render({ onWordPress, request: { character: '感' } });
    await press(tree, 'family-word-감사');
    expect(onWordPress).toHaveBeenCalledWith(expect.objectContaining({ word: '감사' }));
  });

  test('a word with no hanja shows nothing', async () => {
    fetchWordFamilies.mockResolvedValue({ parts: [] });
    expect((await render({ hanja: '' })).toJSON()).toBeNull();
  });

  test('English: a tile per part and the shared piece marked; a word that is its own part has no tile', async () => {
    const respect = { word: 'respect', note: '', definition: 'esteem', sharedIndex: 2, sharedLength: 5 };
    const spect = { character: '7', title: 'spect', note: '', meaning: 'to look', known: [respect], fresh: [] };
    fetchWordFamilies.mockResolvedValue({ parts: [{ ...spect, character: '3', title: 'in-', known: [] }, spect] });
    const tree = await render({ language: 'en', word: 'inspect', hanja: '' });
    expect(tree.root.findAllByProps({ testID: 'family-part-7' }).length).toBeGreaterThan(0);
    expect(rows(tree)).toEqual([]);
    await press(tree, 'family-part-7');
    const [row] = tree.root.findAllByProps({ testID: 'family-word-respect' });
    expect(row.findAll((node) => node.type === 'Text' && node.props.children === 'spect')).toHaveLength(1);
    fetchWordFamilies.mockResolvedValue({ parts: [{ ...spect, isSelf: true }] });
    const single = await render({ language: 'en', word: 'happy', hanja: '' });
    expect(rows(single)).toEqual(['respect']);
    expect(JSON.stringify(single.toJSON())).toContain('"hanja.youKnow"');
    expect(single.root.findAllByProps({ testID: 'family-part-7' })).toHaveLength(0);
  });

  describe('Chinese', () => {
    const QING = {
      character: '情', title: '情', note: 'qíng', meaning: 'feelings', known: entries('爱情'), fresh: entries('热情'),
      components: [
        { character: '忄', role: 'meaning', title: '忄', note: 'heart', known: [], fresh: entries('忙') },
        { character: '青', role: 'sound', title: '青', note: 'qīng', known: [], fresh: entries('请', '清') },
      ],
    };
    const XIN = { character: '心', title: '心', note: 'xīn', meaning: 'heart', known: [], fresh: entries('中心'), components: [], story: 'A heart' };

    test('a piece inside the character opens its own family, and a second tap goes back', async () => {
      fetchWordFamilies.mockResolvedValue({ parts: [XIN, QING] });
      const tree = await render({ language: 'zh', word: '心情', hanja: '' });
      await press(tree, 'family-part-情');
      expect(rows(tree)).toEqual(['爱情', '热情']);
      await press(tree, 'family-sound-青');
      expect(JSON.stringify(tree.toJSON())).toContain('family.charactersWith:青');
      // 情 stays highlighted while its sound part is open.
      expect(isSelected(tree, 'family-part-情')).toBe(true);
      await press(tree, 'family-sound-青');
      expect(rows(tree)).toEqual(['爱情', '热情']);
    });

    test('a character with no sound part shows how to remember it', async () => {
      fetchWordFamilies.mockResolvedValue({ parts: [XIN, QING] });
      const tree = await render({ language: 'zh', word: '心情', hanja: '' });
      expect(JSON.stringify(tree.toJSON())).toContain('A heart');
      await press(tree, 'family-part-情');
      expect(JSON.stringify(tree.toJSON())).not.toContain('A heart');
    });

    test('a single character has no tile of its own', async () => {
      fetchWordFamilies.mockResolvedValue({ parts: [QING] });
      const tree = await render({ language: 'zh', word: '情', hanja: '' });
      expect(tree.root.findAllByProps({ testID: 'family-part-情' })).toHaveLength(0);
      expect(rows(tree)).toEqual(['爱情', '热情']);
    });
  });
});
