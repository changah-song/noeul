// An open card in the Learning / Long-term stack: a Chinese word's pinyin
// comes before its meaning; nothing stray sits beside the word.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Animated } from 'react-native';

jest.mock('@expo/vector-icons', () => ({ Feather: () => null }), { virtual: true });
jest.mock('../../theme', () => ({
  serifForText: () => null,
  fontFamilies: {},
  useTheme: () => ({ colors: new Proxy({}, { get: () => '#000000' }) }),
}));

const WordStack = require('../Learn/WordStack').default;

const textOf = (tree) => tree.root
  .findAll((node) => typeof node.type === 'string' && node.type === 'Text')
  .map((node) => node.props.children)
  .flat(Infinity)
  .filter((child) => typeof child === 'string')
  .join('|');

// The meaning's line: its pinyin span (if any), then the meaning.
const meaningLine = (tree, meaning) => {
  const line = tree.root.findAll((node) => node.type === 'Text'
    && [].concat(node.props.children).includes(meaning))[0];
  return [].concat(line.props.children)
    .filter(Boolean)
    .map((child) => (typeof child === 'string' ? child : child.props.children));
};

const renderCard = async (word, extra = {}) => {
  let tree;
  await act(async () => {
    tree = renderer.create(
      <WordStack
        items={[{ key: 'k', word, showWhen: true, whenLabel: 'Tomorrow', strength: 1, openLabel: 'Open' }]}
        expandedKey="k"
        {...extra}
        labelOpacity={new Animated.Value(0)}
        onToggle={() => {}}
        onOpen={() => {}}
        noDefinitionLabel="No definition"
      />
    );
  });
  return tree;
};

describe('an open Learning card', () => {
  it("shows a Chinese word's pinyin before its meaning", async () => {
    const tree = await renderCard({ word: '顺', language: 'zh', gloss: 'to obey', ipa: 'shùn' });
    expect(meaningLine(tree, 'to obey')).toEqual(['shùn  ', 'to obey']);
  });

  it('takes pinyin stored as hanja as the reading, not as a form beside the word', async () => {
    const tree = await renderCard({ word: '革命', language: 'zh', gloss: 'revolution', hanja: 'gé mìng' });
    expect(meaningLine(tree, 'revolution')).toEqual(['gé mìng  ', 'revolution']);
    expect(textOf(tree).split('gé mìng').length - 1).toBe(1);
  });

  it('shows no pinyin for a Korean word', async () => {
    const tree = await renderCard({ word: '학교', language: 'ko', def: 'school', hanja: '學校' });
    expect(textOf(tree)).toContain('學校');
    expect(meaningLine(tree, 'school')).toEqual(['school']);
  });
});

describe('picking words in the stack', () => {
  it('closes the open card, shows a checkbox, and a tap picks the word', async () => {
    const onSelect = jest.fn();
    const onToggle = jest.fn();
    const word = { word: '顺', language: 'zh', gloss: 'to obey', ipa: 'shùn' };
    const tree = await renderCard(word, {
      selecting: true,
      selectedKeys: new Set(['顺']),
      getKey: (w) => w.word,
      onSelect,
      onToggle,
    });
    expect(textOf(tree)).not.toContain('to obey');
    const box = tree.root.findAll((node) => node.props.accessibilityRole === 'checkbox'
      && typeof node.props.onPress === 'function')[0];
    expect(box.props.accessibilityState).toEqual({ checked: true });
    await act(async () => box.props.onPress());
    expect(onSelect).toHaveBeenCalledWith(word);
    expect(onToggle).not.toHaveBeenCalled();
  });
});

