import React from 'react';
import renderer, { act } from 'react-test-renderer';

// The writing-practice cards: one saved word at a time with its reading and
// meaning, a book filter, dictation (hide the word), listening, and the
// worksheet export of whatever the filter shows.

jest.mock('@expo/vector-icons', () => {
  const icon = () => null;
  return { Feather: icon, MaterialIcons: icon };
}, { virtual: true });
jest.mock('../../contexts/AppContext', () => ({
  useAppContext: () => ({ interfaceLanguage: 'en', isDarkMode: false }),
}));
jest.mock('../../services/pronunciationAudio', () => ({
  playWordPronunciation: jest.fn(async () => 'tts'),
}));
jest.mock('../Learn/worksheetPrompt', () => ({
  promptWorksheetExport: jest.fn(),
}));

jest.setTimeout(30000);

const { playWordPronunciation } = require('../../services/pronunciationAudio');
const { promptWorksheetExport } = require('../Learn/worksheetPrompt');
const WritingPractice = require('../Learn/WritingPractice').default;
const { groupWordsBySource } = require('../Learn/WritingPractice');

const WORDS = [
  { id: 1, word: '学校', def: '학교', ipa: 'xué xiào', language: 'zh', source_book_uri: 'file:///a.epub', source_book_title: '小王子', created_at: '2026-12-01T00:00:00Z' },
  { id: 2, word: '朋友', def: '친구', ipa: 'péng you', language: 'zh', source_book_uri: 'file:///b.epub', source_book_title: '西游记', created_at: '2026-12-03T00:00:00Z' },
  { id: 3, word: '喜欢', def: '좋아하다', ipa: 'xǐ huan', language: 'zh', source_book_uri: 'file:///a.epub', source_book_title: '小王子', created_at: '2026-12-02T00:00:00Z' },
];

const text = (tree) => JSON.stringify(tree.toJSON());
// Only what is on screen (the list's data prop also carries every word).
const shownText = (tree) => tree.root.findAll((node) => node.type === 'Text')
  .map((node) => [].concat(node.props.children).join(''))
  .join('|');
const pressable = (tree, predicate) => tree.root.findAll(
  (node) => typeof node.props.onPress === 'function' && predicate(node)
)[0];
const pressLabel = (tree, label) => act(async () => {
  pressable(tree, (node) => node.props.accessibilityLabel === label).props.onPress();
});
const pressText = (tree, label) => act(async () => {
  pressable(tree, (node) => node.findAll((child) => child.props.children === label).length > 0).props.onPress();
});

const render = async (props = {}) => {
  let tree;
  await act(async () => {
    tree = renderer.create(<WritingPractice words={WORDS} language="zh" onClose={jest.fn()} {...props} />);
  });
  return tree;
};

describe('groupWordsBySource', () => {
  it('groups by book, most words first', () => {
    expect(groupWordsBySource(WORDS, 'Saved')).toEqual([
      { key: 'file:///a.epub', label: '小王子', count: 2 },
      { key: 'file:///b.epub', label: '西游记', count: 1 },
    ]);
  });

  it('labels words without a book with the fallback', () => {
    expect(groupWordsBySource([{ word: '말' }], 'Saved')).toEqual([{ key: '', label: 'Saved', count: 1 }]);
  });
});

describe('WritingPractice', () => {
  beforeEach(() => jest.clearAllMocks());

  it('shows the newest word first with its pinyin and meaning', async () => {
    const tree = await render();
    const output = text(tree);
    expect(output).toContain('朋友');
    expect(output).toContain('péng you');
    expect(output).toContain('친구');
    expect(output).toContain('1 / 3');
  });

  it('filters by book', async () => {
    const tree = await render();
    await pressText(tree, '小王子');
    const output = shownText(tree);
    expect(output).toContain('1 / 2');
    expect(output).not.toContain('朋友');
  });

  it('hides the word for dictation until it is tapped', async () => {
    const tree = await render();
    await act(async () => {
      pressable(tree, (node) => node.props.accessibilityRole === 'switch').props.onPress();
    });
    expect(shownText(tree)).toContain('Tap to show the word');
    expect(shownText(tree)).not.toContain('péng you');
    await act(async () => {
      tree.root.findAll((node) => node.props.accessibilityLabel === 'Tap to show the word'
        && typeof node.props.onPress === 'function')[0].props.onPress();
    });
    expect(shownText(tree)).toContain('péng you');
  });

  it('reads the word aloud in its language', async () => {
    const tree = await render();
    await pressLabel(tree, 'Listen');
    expect(playWordPronunciation).toHaveBeenCalledWith({ word: '朋友', language: 'zh', script: null });
  });

  it('exports the filtered words as a worksheet', async () => {
    const tree = await render();
    await pressText(tree, '小王子');
    await pressLabel(tree, 'Print worksheet');
    const call = promptWorksheetExport.mock.calls[0][0];
    expect(call.language).toBe('zh');
    expect(call.source).toBe('小王子');
    expect(call.words.map((word) => word.word)).toEqual(['喜欢', '学校']);
  });

  it('says how to fill it when nothing is saved', async () => {
    const tree = await render({ words: [] });
    expect(text(tree)).toContain('Words you save while reading');
  });
});
