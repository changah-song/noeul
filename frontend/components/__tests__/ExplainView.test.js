import renderer, { act } from 'react-test-renderer';
import ExplainView, { explanationParts } from '../Read/ExplainView';
import { streamExplainInContext } from '../../services/api/explainInContext';
import { isPhraseSaved, removePhrase, savePhrase } from '../../services/savedPhrases';

jest.mock('../../services/api/explainInContext', () => ({ streamExplainInContext: jest.fn(() => new Promise(() => {})) }));
jest.mock('../../services/savedPhrases', () => ({
  isPhraseSaved: jest.fn(async () => false), savePhrase: jest.fn(async () => {}), removePhrase: jest.fn(async () => {}),
}));
jest.mock('../Read/GrammarView', () => () => null);
jest.mock('../../hooks/useTranslation', () => {
  const t = (key) => key;
  return { useTranslation: () => ({ t }) };
});
jest.mock('../../i18n/userFacing', () => ({ getUserFacingErrorMessage: () => '' }));
jest.mock('@expo/vector-icons', () => ({ MaterialIcons: () => null }), { virtual: true });

describe('explanationParts', () => {
  it('splits a chunk walkthrough into rows and keeps other lines as paragraphs', () => {
    expect(explanationParts('너를 사랑해 — "I love you"\n\n그리움이 — the longing (subject)\nA soft, wistful tone.'))
      .toEqual([
        { chunk: '너를 사랑해', note: '"I love you"' },
        { chunk: '그리움이', note: 'the longing (subject)' },
        { paragraph: 'A soft, wistful tone.' },
      ]);
  });

  it('leaves hyphenated words and a line still streaming in as paragraphs', () => {
    expect(explanationParts('A well-known idiom.\n너를 사랑')).toEqual([
      { paragraph: 'A well-known idiom.' },
      { paragraph: '너를 사랑' },
    ]);
  });

  it('is empty before anything arrives', () => {
    expect(explanationParts('')).toEqual([]);
  });
});

describe('the grammar tab', () => {
  const tabs = async (props) => {
    let tree;
    await act(async () => { tree = renderer.create(<ExplainView text="공감" sentence="나는 공감했다." language="ko" interfaceLanguage="en" {...props} />); });
    const found = tree.root.findAll((node) => node.props.accessibilityRole === 'tab' && node.props.onPress).length;
    act(() => tree.unmount());
    return found > 0;
  };

  it('is there for selected text, not for one word under its definition', async () => {
    expect(await tabs({})).toBe(true);
    expect(await tabs({ inline: true })).toBe(false);
  });
});

describe('phrases in the passage', () => {
  const answer = { explanation: 'He did it on his own.', gloss: 'stand alone', phrases: [{ text: '独当一面', phrase: '独当一面', meaning: 'take charge on one\'s own' }] };
  const mount = async (response, onSaved) => {
    streamExplainInContext.mockResolvedValueOnce(response);
    let tree;
    await act(async () => {
      tree = renderer.create(
        <ExplainView text="他已经能独当一面了" sentence="他已经能独当一面了。" language="zh" interfaceLanguage="en" ownerId="o" bookUri="b" bookTitle="B" onSaved={onSaved} />
      );
    });
    return tree;
  };
  const button = (tree) => tree.root.findAll((node) => node.props.testID === 'save-phrase-独当一面' && node.props.onPress)[0];

  it('can be saved on their own, and taken back', async () => {
    const onSaved = jest.fn();
    const tree = await mount(answer, onSaved);
    expect(JSON.stringify(tree.toJSON())).toContain('take charge on one\'s own');
    await act(async () => button(tree).props.onPress());
    const where = { ownerId: 'o', language: 'zh', sentence: '他已经能独当一面了。', bookUri: 'b', bookTitle: 'B' };
    expect(savePhrase).toHaveBeenCalledWith(answer.phrases[0], where);
    expect(onSaved).toHaveBeenCalled();
    expect(button(tree).props.accessibilityState.selected).toBe(true);
    await act(async () => button(tree).props.onPress());
    expect(removePhrase).toHaveBeenCalledWith(answer.phrases[0], where);
    act(() => tree.unmount());
  });

  it('show as saved when they already are, and not at all from an older server', async () => {
    isPhraseSaved.mockResolvedValueOnce(true);
    let tree = await mount(answer);
    expect(button(tree).props.accessibilityState.selected).toBe(true);
    act(() => tree.unmount());
    tree = await mount({ explanation: 'x', gloss: 'y' });
    expect(button(tree)).toBeUndefined();
    act(() => tree.unmount());
  });
});
