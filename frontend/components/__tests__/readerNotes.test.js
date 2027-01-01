import React from 'react';
import renderer, { act } from 'react-test-renderer';

// What a held passage can do: highlight, take a highlight off and undo it,
// note, and the list beside the contents.

jest.mock('@expo/vector-icons', () => {
  const icon = () => null;
  return { Feather: icon, MaterialIcons: icon, MaterialCommunityIcons: icon };
}, { virtual: true });
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => 'green'),
  setItem: jest.fn(async () => {}),
}));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }), { virtual: true });
jest.mock('../../services/haptics', () => ({ tapCommit() {}, tapSelect() {}, tapUndo() {} }));
jest.mock('../../services/messageBar', () => ({ showMessage: jest.fn() }));
jest.mock('../../hooks/useTranslation', () => {
  const t = (key) => key;
  return { useTranslation: () => ({ t, language: 'en' }) };
});
jest.setTimeout(30000);

const { showMessage } = require('../../services/messageBar');
const usePassageNotes = require('../../hooks/usePassageNotes').default;
const BookNotesList = require('../Read/BookNotesList').default;
const { bookNotesList } = require('../../services/bookNotesList');

const row = { id: 'h1', spineIndex: 1, blockId: 'p-2', startOffset: 3, endOffset: 9, text: 'passage', color: 'blue', note: 'hm', chapterLabel: 'Two', progress: 0.2 };
const selection = { spineIndex: 1, text: 'passage', ranges: [{ blockId: 'p-2', sourceStartOffset: 3, sourceEndOffset: 9, text: 'passage' }], box: { x: 10, y: 600, width: 100, height: 30 } };

const makeMarks = (highlights = []) => ({
  highlights,
  add: jest.fn(async () => []),
  recolor: jest.fn(async () => {}),
  setNote: jest.fn(async () => {}),
  remove: jest.fn(async () => {}),
  restore: jest.fn(async () => {}),
});

const useIt = async (props) => {
  const current = {};
  const Probe = () => {
    const [draft, setDraft] = React.useState(null);
    const [card, setCard] = React.useState(null);
    Object.assign(current, usePassageNotes({ draft, setDraft, card, setCard, chapterLabel: 'Two', progress: 0.2, ...props }), { draft, card });
    return null;
  };
  await act(async () => { renderer.create(<Probe />); });
  return current;
};

describe('usePassageNotes', () => {
  beforeEach(() => showMessage.mockClear());

  it('highlights plain text and lets go of it', async () => {
    const marks = makeMarks();
    const dismiss = jest.fn();
    const it = await useIt({ marks, selection, dismiss });
    expect(it.heldColor).toBeNull();
    await act(async () => it.pickColor('yellow'));
    expect(marks.add).toHaveBeenCalledWith(
      [{ spineIndex: 1, blockId: 'p-2', startOffset: 3, endOffset: 9, text: 'passage' }],
      { chapterLabel: 'Two', progress: 0.2, color: 'yellow' }
    );
    expect(dismiss).toHaveBeenCalled();
  });

  it('recolours or removes a held highlight, with an undo', async () => {
    const marks = makeMarks([row]);
    const it = await useIt({ marks, selection, dismiss() {} });
    expect(it.heldColor).toBe('blue');
    await act(async () => it.pickColor('yellow'));
    expect(marks.recolor).toHaveBeenCalledWith(['h1'], 'yellow');
    await act(async () => it.removeHeld());
    expect(marks.remove).toHaveBeenCalledWith(['h1']);
    const message = showMessage.mock.calls[0][0];
    expect(message.text).toBe('highlight.removedWithNote');
    message.onAction();
    expect(marks.restore).toHaveBeenCalledWith(['h1']);
  });

  it('keeps a note in the last colour used, and nothing when it is left empty', async () => {
    const marks = makeMarks();
    const it = await useIt({ marks, selection, dismiss() {} });
    await act(async () => it.writeNote());
    expect(it.draft).toMatchObject({ quote: 'passage', note: '', color: 'green', ids: [] });
    await act(async () => it.finishNote({ note: '', color: 'green' }));
    expect(marks.add).not.toHaveBeenCalled();
    await act(async () => it.writeNote());
    await act(async () => it.finishNote({ note: 'so sad', color: 'green' }));
    expect(marks.add.mock.calls[0][1]).toMatchObject({ note: 'so sad', color: 'green' });
  });

  it('edits the note read from its mark', async () => {
    const marks = makeMarks([row]);
    const it = await useIt({ marks, selection: null, dismiss() {} });
    await act(async () => it.openCard({ id: 'h1' }));
    expect(it.card.row.note).toBe('hm');
    await act(async () => it.editCard());
    expect(it.card).toBeNull();
    await act(async () => it.finishNote({ note: '', color: 'blue' }));
    expect(marks.setNote).toHaveBeenCalledWith('h1', '');
    expect(marks.recolor).not.toHaveBeenCalled();
  });
});

describe('BookNotesList', () => {
  it('filters, goes to a passage and removes one', async () => {
    const items = bookNotesList({
      highlights: [row, { ...row, id: 'h2', startOffset: 20, color: 'yellow', note: '' }],
      bookmarks: [{ id: 'b1', spineIndex: 2, pageIndex: 0, chapterLabel: 'Three', progress: 0.4 }],
    });
    const onSelect = jest.fn();
    const onRemove = jest.fn();
    let tree;
    await act(async () => {
      tree = renderer.create(<BookNotesList items={items} currentChapter="Three" onSelect={onSelect} onRemove={onRemove} />);
    });
    const find = (id) => tree.root.findAll((node) => node.props.testID === id && node.props.onPress)[0];
    expect(JSON.stringify(tree.toJSON())).toContain('read.youAreHere');
    await act(async () => find('notes-filter-yellow').props.onPress());
    expect(find('notes-item-h1')).toBeUndefined();
    find('notes-item-h2').props.onPress();
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'h2' }));
    find('notes-remove-h2').props.onPress();
    expect(onRemove).toHaveBeenCalledWith(expect.objectContaining({ id: 'h2' }));
  });
});
