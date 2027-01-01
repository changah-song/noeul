import React from 'react';
import renderer, { act } from 'react-test-renderer';

// The note editor with its microphone: what is said goes after what was
// written, typing takes over from the voice, and leaving keeps the note.

let mockListener = null;
const mockStart = jest.fn(async () => {});
const mockCancel = jest.fn();
jest.mock('../../modules/note-dictation/src', () => ({
  canDictate: () => true,
  requestDictationPermission: jest.fn(async () => true),
  startDictation: (...args) => mockStart(...args),
  stopDictation: jest.fn(),
  cancelDictation: () => mockCancel(),
  onDictation: (listener) => {
    mockListener = listener;
    return { remove() {} };
  },
}));
jest.mock('@expo/vector-icons', () => {
  const icon = () => null;
  return { Feather: icon, MaterialIcons: icon };
}, { virtual: true });
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock('../../services/listenPlayer', () => ({
  voiceLocaleFor: (code) => ({ en: 'en-US', ko: 'ko-KR' })[code],
}));
jest.mock('../../contexts/AppContext', () => ({
  useAppContext: () => ({ interfaceLanguage: 'en', isDarkMode: false }),
}));
jest.setTimeout(30000);

const NoteEditor = require('../Read/NoteEditor').default;
const byId = (tree, id) => tree.root.findAll((node) => node.props.testID === id)[0];

const mount = (draft, onDone = jest.fn()) => {
  let tree;
  act(() => {
    tree = renderer.create(
      <NoteEditor draft={draft} interfaceLanguage="en" bookLanguage="ko" onDone={onDone} />
    );
  });
  return { tree, onDone };
};

describe('NoteEditor', () => {
  beforeEach(() => {
    mockStart.mockClear();
    mockCancel.mockClear();
  });

  it('writes down what is said after what is there, and switches language', async () => {
    const { tree, onDone } = mount({ quote: '그리움', note: 'First.', color: 'green' });
    await act(async () => { byId(tree, 'note-mic').props.onPress(); });
    expect(mockStart).toHaveBeenCalledWith('en-US');

    act(() => mockListener({ type: 'partial', text: 'she' }));
    act(() => mockListener({ type: 'partial', text: 'she misses home' }));
    expect(byId(tree, 'note-input').props.value).toBe('First. she misses home');

    // The other language: what was made of it in this one goes.
    await act(async () => { byId(tree, 'note-language').props.onPress(); });
    expect(mockStart).toHaveBeenLastCalledWith('ko-KR');
    expect(byId(tree, 'note-input').props.value).toBe('First.');
    act(() => mockListener({ type: 'final', text: '집이 그립다' }));
    act(() => mockListener({ type: 'end' }));

    act(() => byId(tree, 'note-done').props.onPress());
    expect(onDone).toHaveBeenCalledWith({ note: 'First. 집이 그립다', color: 'green' });
  });

  it('lets typing take over, and ignores the voice after that', async () => {
    const { tree } = mount({ quote: 'x', note: '', color: 'yellow' });
    await act(async () => { byId(tree, 'note-mic').props.onPress(); });
    act(() => mockListener({ type: 'partial', text: 'hello' }));
    act(() => byId(tree, 'note-input').props.onChangeText('hello!'));
    expect(mockCancel).toHaveBeenCalled();
    act(() => mockListener({ type: 'final', text: 'hello there' }));
    expect(byId(tree, 'note-input').props.value).toBe('hello!');
  });

  it('says why when the microphone is not allowed', async () => {
    const { requestDictationPermission } = require('../../modules/note-dictation/src');
    requestDictationPermission.mockResolvedValueOnce(false);
    const { tree } = mount({ quote: 'x', note: '', color: 'yellow' });
    await act(async () => { byId(tree, 'note-mic').props.onPress(); });
    expect(mockStart).not.toHaveBeenCalled();
    expect(JSON.stringify(tree.toJSON())).toContain('can’t use the microphone');
  });
});
