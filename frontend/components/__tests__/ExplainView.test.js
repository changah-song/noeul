import renderer, { act } from 'react-test-renderer';
import ExplainView, { explanationParts } from '../Read/ExplainView';

jest.mock('../../services/api/explainInContext', () => ({ streamExplainInContext: jest.fn(() => new Promise(() => {})) }));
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
