import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { StyleSheet, Text } from 'react-native';

// The sentence's translation under the definition, with the tapped word's
// match in red.

jest.mock('../../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (key) => key, language: 'en' }) }));
jest.mock('../../services/chapterTranslations', () => ({
  chapterTranslations: { peek: jest.fn(), translate: jest.fn() },
}));
jest.mock('../../services/wordInTranslation', () => ({
  ...jest.requireActual('../../services/wordInTranslation'),
  findWordInTranslation: jest.fn(),
}));
jest.mock('../../services/api/client', () => ({ api: { post: jest.fn() } }));

const { chapterTranslations } = require('../../services/chapterTranslations');
const { findWordInTranslation } = require('../../services/wordInTranslation');
const SentenceTranslation = require('../Read/SentenceTranslation').default;

const TEXT = 'He turned the light off.';
const props = { sentence: '그는 불을 껐다.', sourceLanguage: 'ko', targetLanguage: 'en', readerFontSize: 18 };
const red = (tree) => tree.root.findAllByType(Text)
  .filter((node) => typeof node.props.children === 'string' && StyleSheet.flatten(node.props.style)?.color)
  .filter((node) => !StyleSheet.flatten(node.props.style)?.fontFamily)
  .map((node) => node.props.children);
const shown = (tree) => tree.root.findAllByType(Text)
  .map((node) => node.props.children).filter((child) => typeof child === 'string').join('');

let tree;
const render = async (extra) => act(async () => {
  const element = <SentenceTranslation {...props} {...extra} />;
  if (tree) tree.update(element); else tree = renderer.create(element);
});

beforeEach(() => {
  tree = null;
  chapterTranslations.peek.mockReset().mockReturnValue(TEXT);
  chapterTranslations.translate.mockReset();
  findWordInTranslation.mockReset();
});
afterEach(async () => act(async () => tree?.unmount()));

it('marks the match, and drops it the moment another word is tapped', async () => {
  findWordInTranslation.mockResolvedValueOnce([[3, 9], [20, 23]]);
  await render({ word: '껐다', wordOffset: 6 });
  expect(shown(tree)).toBe(TEXT);
  expect(red(tree)).toEqual(['turned', 'off']);

  let answer;
  findWordInTranslation.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
  await render({ word: '불을', wordOffset: 3 });
  expect(red(tree)).toEqual([]);
  await act(async () => answer([[14, 19]]));
  expect(red(tree)).toEqual(['light']);
});

describe('covered', () => {
  const marked = () => tree.root.findAllByType(Text).filter((node) => {
    return StyleSheet.flatten(node.props.style)?.color === 'transparent';
  });

  it('waits for the match, then hides it until it is tapped', async () => {
    let answer;
    findWordInTranslation.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    const onReveal = jest.fn();
    await render({ word: '껐다', covered: true, onReveal });
    expect(shown(tree)).not.toContain('turned');

    await act(async () => answer([[3, 9]]));
    expect(marked().map((node) => node.props.children)).toEqual(['turned']);
    marked()[0].props.onPress();
    expect(onReveal).toHaveBeenCalled();

    await render({ word: '껐다', covered: false });
    expect(marked()).toEqual([]);
    expect(red(tree)).toEqual(['turned']);
  });

  it('lays drifting dots over the words, which scatter and go', async () => {
    jest.useFakeTimers();
    const HiddenWords = require('../Read/HiddenWords').default;
    const lines = (...rows) => ({ nativeEvent: { lines: rows.map(([text, width], index) => ({ text, width, x: 0, y: index * 24, height: 24 })) } });
    findWordInTranslation.mockResolvedValue([[3, 9]]);
    await render({ word: '껐다', covered: true });
    const sentence = tree.root.findAllByType(Text).find((node) => node.props.accessibilityLabel);
    await act(async () => sentence.props.onTextLayout(lines(['He turned the ', 100], ['light off.', 70])));
    const copies = tree.root.findByType(HiddenWords).findAllByType(Text);
    expect(copies.map((node) => node.props.children)).toEqual(['turned', 'He turned']);
    await act(async () => copies.forEach((node, index) => node.props.onTextLayout(lines([node.props.children, [44, 63][index]]))));
    const box = tree.root.findByType(HiddenWords).findAll((node) => StyleSheet.flatten(node.props.style)?.width === 44)[0];
    expect(StyleSheet.flatten(box.props.style).left).toBe(19);

    await render({ word: '껐다', covered: false });
    expect(tree.root.findAllByType(HiddenWords)).toHaveLength(1);
    await act(async () => jest.advanceTimersByTime(800));
    expect(tree.root.findByType(HiddenWords).children).toHaveLength(0);
    jest.useRealTimers();
  });

  it('shows the sentence anyway when no match comes', async () => {
    jest.useFakeTimers();
    findWordInTranslation.mockReturnValueOnce(new Promise(() => {}));
    await render({ word: '껐다', covered: true });
    expect(shown(tree)).not.toContain('turned');
    await act(async () => jest.advanceTimersByTime(2100));
    expect(shown(tree)).toBe(TEXT);
    jest.useRealTimers();
  });
});

it('stays plain without a match', async () => {
  findWordInTranslation.mockResolvedValue([]);
  await render({ word: '그는' });
  expect(shown(tree)).toBe(TEXT);
  expect(red(tree)).toEqual([]);
});

it('fetches a sentence the chapter did not cover, and offers another try', async () => {
  chapterTranslations.peek.mockReturnValue(null);
  chapterTranslations.translate.mockResolvedValueOnce('').mockResolvedValueOnce(TEXT);
  findWordInTranslation.mockResolvedValue([]);
  await render({ word: '껐다' });
  expect(findWordInTranslation).not.toHaveBeenCalled();
  const retry = tree.root.findAll((node) => node.props.accessibilityRole === 'button' && node.props.onPress)[0];
  await act(async () => retry.props.onPress());
  expect(shown(tree)).toBe(TEXT);
});

describe('hiddenParts', () => {
  const { hiddenParts } = require('../Read/HiddenWords');
  const parts = (...args) => hiddenParts(...args).map(({ words, through, rtl }) => [words, through, rtl]);
  const rows = (...texts) => texts.map((text) => ({ text }));

  it('follows words over a line break', () => {
    expect(parts('I looked at it with care.', [[2, 24]], rows('I looked at ', 'it with care.')))
      .toEqual([['looked at', 'I looked at', false], ['it with care', 'it with care', false]]);
  });
  it('finds each of the same word in its own place', () => {
    expect(parts('no, no and no', [[4, 6], [11, 13]], rows('no, no and ', 'no')))
      .toEqual([['no', 'no, no', false], ['no', 'no', false]]);
  });
  it('counts from the right in Arabic', () => {
    expect(parts('نظر إليه', [[0, 3]], rows('نظر إليه'))).toEqual([['نظر', 'نظر', true]]);
  });
});
