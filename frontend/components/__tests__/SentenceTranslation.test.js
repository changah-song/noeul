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
afterEach(async () => act(async () => tree.unmount()));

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
