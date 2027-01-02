import React from 'react';
import { Text } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

let mockPacks = {};
jest.mock('@expo/vector-icons', () => ({ Feather: () => null, MaterialIcons: () => null }), { virtual: true });
jest.mock('react-native-tts', () => ({}), { virtual: true });
jest.mock('../../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (key) => key }) }));
jest.mock('../../services/voiceDownloads', () => ({ openVoiceDownloads: jest.fn() }));
jest.mock('../../services/naturalVoices', () => ({
  PHONE_VOICE: 'phone',
  useNaturalVoices: (locale) => mockPacks[locale] || null,
}));
jest.mock('../../services/listenPlayer', () => ({
  LISTEN_PITCHES: [0.85, 1, 1.15],
  bestVoiceIn: () => null,
  loadWorkingVoices: async () => ({ defaultVoice: true, voices: [{ id: 'smt-f', number: 1 }] }),
}));
jest.mock('../ui/BottomSheet', () => ({ children }) => children);

const ListenVoiceSheet = require('../Read/ListenVoiceSheet').default;

const pack = (state) => ({
  pack: 'neutts',
  progress: 0,
  megabytes: 73,
  credit: 'NeuTTS',
  voices: [{ id: 'natural:neutts:junho', label: 'Junho', gender: 'male' }, { id: 'natural:neutts:minji', label: 'Minji', gender: 'female' }],
  download: jest.fn(async () => true),
  cancel: jest.fn(),
  remove: jest.fn(),
  ...state,
});

const show = async (props) => {
  jest.useFakeTimers();
  let tree;
  await act(async () => {
    tree = TestRenderer.create(
      <ListenVoiceSheet visible colors={{}} insets={{ top: 0, bottom: 0 }} locale="ko-KR" pitch={1} {...props} />
    );
  });
  await act(async () => { await jest.advanceTimersByTimeAsync(400); });
  jest.useRealTimers();
  return tree.root;
};
const texts = (root) => root.findAllByType(Text).map((node) => node.props.children);
// The voices marked as chosen, by their label.
const chosen = (root) => [...new Set(root
  .findAll((node) => node.props.accessibilityRole === 'radio' && node.props.accessibilityState?.checked)
  .map((node) => node.props.accessibilityLabel))]
  .filter((label) => !/Pitch/.test(label));
const press = (root, label) => root.findAll((node) => node.props.onPress && texts(node).includes(label)).at(-1).props.onPress();

beforeEach(() => { mockPacks = {}; });

describe('ListenVoiceSheet', () => {
  it('shows only the phone voices where there are no natural ones', async () => {
    const root = await show();
    expect(texts(root)).not.toContain('read.naturalVoices');
    expect(chosen(root)).toEqual(['read.listenVoiceDefault']);
  });

  it('offers the download, then reads with the new voices', async () => {
    mockPacks['ko-KR'] = pack({ status: 'missing' });
    const onNaturalVoicesReady = jest.fn();
    const root = await show({ onNaturalVoicesReady });
    await act(async () => { press(root, 'read.naturalVoicesDownload'); });
    expect(mockPacks['ko-KR'].download).toHaveBeenCalled();
    expect(onNaturalVoicesReady).toHaveBeenCalledWith('book');
  });

  it('can be cancelled while downloading', async () => {
    mockPacks['ko-KR'] = pack({ status: 'downloading', progress: 0.4 });
    const root = await show();
    press(root, 'common.cancel');
    expect(mockPacks['ko-KR'].cancel).toHaveBeenCalled();
  });

  it('marks exactly one voice, whichever was chosen', async () => {
    mockPacks['ko-KR'] = pack({ status: 'ready' });
    expect(chosen(await show())).toEqual(['Junho, read.listenVoiceMale']);
    expect(chosen(await show({ voiceId: 'natural:neutts:minji' }))).toEqual(['Minji, read.listenVoiceFemale']);
    expect(chosen(await show({ voiceId: 'phone' }))).toEqual(['read.listenVoiceDefault']);
    expect(chosen(await show({ voiceId: 'smt-f' }))).toEqual(['read.listenVoiceNumber']);
  });

  it('keeps the phone default choosable beside natural voices', async () => {
    mockPacks['ko-KR'] = pack({ status: 'ready' });
    const onSelectVoice = jest.fn();
    const root = await show({ onSelectVoice });
    press(root, 'read.listenVoiceDefault');
    expect(onSelectVoice).toHaveBeenCalledWith('phone');
  });

  it('has no tabs when both languages are the same', async () => {
    expect((await show({ translationLocale: 'ko-KR' })).findAllByProps({ accessibilityRole: 'tab' })).toHaveLength(0);
  });

  it('gives each language a tab with its flag and name, the learned one first', async () => {
    const root = await show({ translationLocale: 'zh-TW' });
    expect(texts(root)).toEqual(expect.arrayContaining(['🇰🇷', 'language.ko', '🇹🇼', '繁體中文']));
    expect(root.findAll((node) => node.props.accessibilityRole === 'tab' && node.props.accessibilityState?.selected)
      .every((node) => node.props.accessibilityLabel === 'language.ko, profile.learningLanguage')).toBe(true);
  });

  it('shows and changes only the voice of the open tab', async () => {
    mockPacks['ko-KR'] = pack({ status: 'ready' });
    const onSelectVoice = jest.fn();
    const onSelectTranslationVoice = jest.fn();
    const root = await show({
      translationLocale: 'en-US', onSelectVoice, onSelectTranslationVoice, voiceHint: 'book', translationVoiceHint: 'translations',
    });
    expect(chosen(root)).toEqual(['Junho, read.listenVoiceMale']);
    expect(texts(root)).toContain('book');
    await act(async () => { press(root, 'English'); });
    expect(chosen(root)).toEqual(['read.listenVoiceDefault']);
    expect(texts(root)).toContain('translations');
    expect(texts(root)).not.toContain('book');
    press(root, 'read.listenVoiceNumber');
    expect(onSelectTranslationVoice).toHaveBeenCalledWith('smt-f');
    expect(onSelectVoice).not.toHaveBeenCalled();
  });

  it('offers a shared pack under either language', async () => {
    mockPacks['ko-KR'] = pack({ status: 'missing' });
    mockPacks['zh-CN'] = pack({ status: 'missing' });
    const root = await show({ translationLocale: 'zh-CN' });
    expect(texts(root).filter((text) => text === 'read.naturalVoices')).toHaveLength(1);
    await act(async () => { press(root, '简体中文'); });
    expect(texts(root)).toContain('read.naturalVoicesDownload');
  });

  it('is a popup above the listen bar in the reader, which the back button closes', async () => {
    const { BackHandler, StyleSheet } = require('react-native');
    const back = jest.spyOn(BackHandler, 'addEventListener').mockReturnValue({ remove: jest.fn() });
    const onClose = jest.fn();
    const root = await show({ above: 102, onClose });
    expect(root.findAll((node) => StyleSheet.flatten(node.props.style)?.bottom === 102).length).toBeGreaterThan(0);
    expect(chosen(root)).toEqual(['read.listenVoiceDefault']);
    expect(back.mock.calls.at(-1)[1]()).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
    root.findAll((node) => node.props.onPress && node.props.accessibilityLabel === 'common.close')[0].props.onPress();
    expect(onClose).toHaveBeenCalledTimes(2);
    back.mockRestore();
  });
});
