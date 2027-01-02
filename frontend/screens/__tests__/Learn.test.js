import React from 'react';
import renderer, { act } from 'react-test-renderer';

// Learn: due words are listed for swiping on the Today tab, words waiting
// for their next review sit in their stage tab with when they come back. A
// swipe moves a word to its stage, Undo brings it back. The avatar opens Profile.

jest.mock('@expo/vector-icons', () => ({
  Feather: () => null,
  MaterialIcons: () => null,
  MaterialCommunityIcons: () => null,
}), { virtual: true });
jest.mock('@react-navigation/native', () => {
  const { useEffect } = require('react');
  return { useFocusEffect: (effect) => useEffect(effect, [effect]) };
});
jest.mock('../../contexts/AppContext', () => ({
  useAppContext: () => ({ targetLanguage: 'ko', interfaceLanguage: 'en' }),
}));
jest.mock('../../contexts/LocalOwnerContext', () => ({
  useLocalOwner: () => ({ activeOwnerId: 'owner-1', syncGeneration: 1, syncPaused: false }),
}));
jest.mock('../../hooks/useTranslation', () => ({
  useTranslation: () => ({
    language: 'en',
    t: (key, params = {}) => (
      Object.keys(params).length > 0 ? `${key}(${Object.values(params).join(',')})` : key
    ),
  }),
}));
const mockRows = [];
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));
jest.mock('../../services/Database', () => ({
  addRelatedKnownWord: jest.fn(),
  fsrsSchedule: jest.fn(() => null),
  getAllBooksWordCandidates: jest.fn(() => Promise.resolve([])),
  getCachedPKnown: jest.fn(),
  getVocabContexts: jest.fn(() => Promise.resolve([])),
  getRelatedKnownWords: jest.fn(() => Promise.resolve([])),
  getWordDifficulties: jest.fn(() => Promise.resolve({})),
  insertData: jest.fn(),
  logInteractionEvent: jest.fn(() => Promise.resolve()),
  recordReviewOutcome: jest.fn(() => Promise.resolve()),
  removeData: jest.fn(),
  removeRelatedKnownWord: jest.fn(),
  updateFavorite: jest.fn(),
  restoreLearnedWord: jest.fn(),
  viewData: jest.fn(() => Promise.resolve(mockRows)),
  vocabEntryExists: jest.fn(),
}));
// The audio review player drives the phone's text-to-speech engine.
jest.mock('../../components/Learn/AudioReview', () => () => null);
jest.mock('../../services/worksheetExport', () => ({
  worksheetHtmlFor: jest.fn(() => '<html><head></head><body></body></html>'),
  printWorksheet: jest.fn(),
  saveWorksheetPdf: jest.fn(),
}));
jest.mock('react-native-webview', () => {
  const ReactLocal = require('react');
  return { WebView: (props) => ReactLocal.createElement('WebView', props) };
});
// The shared top bar reads the reading goal; only its profile button matters here.
jest.mock('../../components/shared/AppTopBar', () => {
  const { TouchableOpacity } = require('react-native');
  const AppTopBar = ({ onProfilePress }) => (
    <TouchableOpacity accessibilityLabel="tabs.profile" onPress={onProfilePress} />
  );
  return { __esModule: true, default: AppTopBar, TopBarCalendar: () => null };
});
jest.mock('../../services/supabase', () => ({
  recordCloudVocabReview: jest.fn(),
  supabase: { auth: { getUser: jest.fn(() => Promise.resolve({ data: { user: null } })) } },
  toggleCloudRelatedKnownWord: jest.fn(),
}));
jest.mock('../../services/preferencesCloudSync', () => ({
  fetchUserPreferences: jest.fn(() => Promise.resolve(null)),
  getTimestampMs: () => 0,
  updateUserPreferenceFields: jest.fn(() => Promise.resolve()),
}));
jest.mock('../../services/api/hanjaRelated', () => ({ fetchHanjaRelated: jest.fn() }));
// A saved word's hooks (first sentence translated, memory tricks, breakdown).
jest.mock('../../services/api/wordHooks', () => ({ fetchWordHook: jest.fn(async () => null) }));
jest.mock('../../services/userDataSyncQueue', () => ({ requestUserDataSync: jest.fn() }));
jest.mock('../../services/localOwnerCoordinator', () => ({ isCurrentSyncGeneration: () => true }));
// The word detail's play button reads the word with the phone's voice.
jest.mock('../../services/pronunciationAudio', () => ({ playWordPronunciation: jest.fn(async () => 'tts') }));
// English and Chinese words with no cached short meaning (or pinyin) ask the
// dictionary for it.
jest.mock('../../services/dictionaryLookup', () => ({ backfillSavedWordEntries: jest.fn(async () => new Map()) }));

const { Animated } = require('react-native');
jest.spyOn(Animated, 'timing').mockImplementation((value, config) => ({
  start: (callback) => { value.setValue(config.toValue); callback?.({ finished: true }); },
  stop: () => {},
}));
// Timings end at once here, so a loop of them would never stop.
jest.spyOn(Animated, 'loop').mockImplementation(() => ({ start: () => {}, stop: () => {} }));
jest.setTimeout(30000);

const Learn = require('../Learn').default;

const day = 86_400_000;
const row = (overrides) => ({
  word: '정직',
  hanja: '正直',
  def: 'honesty; integrity',
  language: 'ko',
  level: 'unorganized',
  created_at: new Date(Date.now() - day).toISOString(),
  next_review_at: null,
  last_reviewed_at: null,
  correct_count: 0,
  wrong_count: 0,
  ...overrides,
});

const Database = require('../../services/Database');
const mounted = [];
// Learn reads the safe-area insets (to place the timeline scrubber).
const { SafeAreaProvider } = require('react-native-safe-area-context');
const SAFE_AREA = { frame: { x: 0, y: 0, width: 360, height: 780 }, insets: { top: 24, left: 0, right: 0, bottom: 0 } };
const withSafeArea = (node) => <SafeAreaProvider initialMetrics={SAFE_AREA}>{node}</SafeAreaProvider>;
// For tests on fake timers: no real-time wait for the first load.
const renderLearnSync = async () => {
  let tree;
  await act(async () => {
    tree = renderer.create(withSafeArea(<Learn navigation={{ navigate: jest.fn() }} user={null} />));
  });
  mounted.push(tree);
  await act(async () => {});
  return tree;
};

const renderLearn = async (navigation = { navigate: jest.fn() }) => {
  let tree;
  await act(async () => {
    tree = renderer.create(withSafeArea(<Learn navigation={navigation} user={null} />));
  });
  mounted.push(tree);
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  return tree;
};

// What the screen shows, as one string (tab labels carry their counts, as a
// nested Text, so each Text's nested strings are joined into one).
const textOf = (tree) => {
  const flatten = (node) => {
    if (node == null) return '';
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(flatten).join('');
    return [].concat(node.children || []).map(flatten).join('');
  };
  const texts = [];
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (node.type === 'Text') { texts.push(flatten(node)); return; }
    [].concat(node.children || []).forEach(walk);
  };
  walk(tree.toJSON());
  return texts.join('\n');
};
const pressTab = async (tree, label) => {
  const tab = tree.root.findAll((node) => typeof node.props.onPress === 'function'
    && node.findAll((child) => child.type === 'Text' && [].concat(child.props.children).join('').startsWith(label)).length > 0)
    .pop();
  await act(async () => tab.props.onPress());
};
// A due word's swipe row: the only rows with the known / unknown actions.
const swipeRows = (tree) => tree.root.findAll((node) => (
  Array.isArray(node.props.accessibilityActions) && typeof node.props.onAccessibilityAction === 'function'
));

beforeEach(() => {
  mockRows.length = 0;
});
// Unmount so no timer (the first-visit swipe nudge) fires after the test.
afterEach(() => {
  act(() => { mounted.splice(0).forEach((tree) => tree.unmount()); });
});

it('lists a newly saved word for swiping under New words', async () => {
  mockRows.push(row({}));
  const tree = await renderLearn();
  expect(textOf(tree)).toContain('Learn.when.today 1');
  expect(swipeRows(tree).length).toBeGreaterThan(0);
  expect(textOf(tree)).toContain('learn.sectionNew');
  expect(textOf(tree)).not.toContain('learn.sectionReturning');
});

it('keeps a word scheduled for later out of the due list and in its queue', async () => {
  mockRows.push(row({
    level: 'mid',
    last_reviewed_at: new Date(Date.now() - day).toISOString(),
    next_review_at: new Date(Date.now() + 3 * day).toISOString(),
    correct_count: 1,
  }));
  mockRows.push(row({
    word: '처녀',
    hanja: '處女',
    def: 'maiden',
    level: 'bad',
    last_reviewed_at: new Date(Date.now() - 3 * day).toISOString(),
    next_review_at: new Date(Date.now() - day).toISOString(),
    wrong_count: 1,
  }));
  const tree = await renderLearn();
  expect(textOf(tree)).toContain('Learn.when.today 1');
  expect(textOf(tree)).toContain('learn.stageLearningTab 1');
  await pressTab(tree, 'learn.stageLearningTab');
  // A card in the stack, with its day on the timeline beside it.
  expect(textOf(tree)).toContain('정직');
  // The row capitalises the label's first letter.
  expect(textOf(tree).toLowerCase()).toContain('learn.when.indays(3)');
});

it('says all caught up when nothing is due', async () => {
  mockRows.push(row({
    level: 'good',
    last_reviewed_at: new Date().toISOString(),
    next_review_at: new Date(Date.now() + 5 * day).toISOString(),
    correct_count: 2,
  }));
  const tree = await renderLearn();
  expect(textOf(tree)).toContain('learn.allCaughtUp');
  expect(swipeRows(tree)).toHaveLength(0);
});

it('moves a swiped word to its queue at once and Undo brings it back', async () => {
  jest.useFakeTimers();
  mockRows.push(row({}));
  const tree = await renderLearnSync();
  await act(async () => {
    swipeRows(tree)[0].props.onAccessibilityAction({ nativeEvent: { actionName: 'unknown' } });
  });
  expect(textOf(tree)).toContain('learn.stageLearningTab 1');
  expect(swipeRows(tree)).toHaveLength(0);
  expect(Database.recordReviewOutcome).not.toHaveBeenCalled();
  // A never-reviewed word is scheduled as a first review (no elapsed days),
  // the same way the stored review will be, so it does not change tabs later.
  expect(Database.fsrsSchedule.mock.calls.every(([word, , days]) => word.last_reviewed_at || days === null)).toBe(true);

  const undo = tree.root.findAll((node) => node.props.accessibilityLabel === 'common.undo'
    && typeof node.props.onPress === 'function')[0];
  await act(async () => undo.props.onPress());
  expect(textOf(tree)).toContain('Learn.when.today 1');
  expect(swipeRows(tree).length).toBeGreaterThan(0);

  // Swiped again and left alone, the grade is stored once Undo times out.
  await act(async () => {
    swipeRows(tree)[0].props.onAccessibilityAction({ nativeEvent: { actionName: 'known' } });
  });
  await act(async () => { jest.advanceTimersByTime(7000); });
  expect(Database.recordReviewOutcome).toHaveBeenCalledTimes(1);
  expect(Database.recordReviewOutcome.mock.calls[0][4]).toBe('good');
  jest.useRealTimers();
});

it('opens Profile from the avatar', async () => {
  const navigation = { navigate: jest.fn() };
  const tree = await renderLearn(navigation);
  const avatar = tree.root.findAll((node) => node.props.accessibilityLabel === 'tabs.profile'
    && typeof node.props.onPress === 'function')[0];
  await act(async () => avatar.props.onPress());
  expect(navigation.navigate).toHaveBeenCalledWith('Profile');
});

it('shows a saved English word by its short meaning, fetched once when this device has none', async () => {
  const { backfillSavedWordEntries } = require('../../services/dictionaryLookup');
  backfillSavedWordEntries.mockImplementationOnce(async () => new Map([['hope', { gloss: '희망', pronunciation: null }]]));
  const long = '(어떤 일이) 일어나기를 바라면서, 그것이 일어날지도 모른다는 기대감을 갖는 것. [that(+ 절); 또는 so와 함께 사용].';
  mockRows.push(row({ word: 'hope', hanja: null, def: long, language: 'en' }));
  const tree = await renderLearn();
  await act(async () => { await Promise.resolve(); });
  expect(backfillSavedWordEntries).toHaveBeenCalledWith(['hope'], expect.objectContaining({ language: 'en' }));
  const shown = textOf(tree);
  expect(shown).toContain('희망');
  expect(shown).not.toContain('[that(+ 절)');
});

const learningRow = (overrides = {}) => row({
  level: 'mid',
  last_reviewed_at: new Date(Date.now() - day).toISOString(),
  next_review_at: new Date(Date.now() + 3 * day).toISOString(),
  correct_count: 1,
  ...overrides,
});
const pressLabel = async (tree, label) => {
  const target = tree.root.findAll((node) => node.props.accessibilityLabel === label
    && typeof node.props.onPress === 'function')[0];
  await act(async () => target.props.onPress());
};

it('shows the Learning tab one card at a time, word, reading and meaning large', async () => {
  mockRows.push(learningRow());
  mockRows.push(learningRow({ word: '처녀', hanja: '處女', def: 'maiden' }));
  const tree = await renderLearn();
  await pressTab(tree, 'learn.stageLearningTab');
  // The stack first; the writing-practice screen and its pill are gone.
  expect(textOf(tree)).not.toContain('writing.open');
  expect(tree.root.findAll((node) => node.props.snapToInterval).length).toBe(0);

  await pressLabel(tree, 'learn.viewCards');
  expect(tree.root.findAll((node) => node.props.snapToInterval).length).toBeGreaterThan(0);
  const shown = textOf(tree);
  expect(shown).toContain('정직');
  expect(shown).toContain('jeong-jik');
  expect(shown).toContain('honesty; integrity');
  // Back to the stack.
  await pressLabel(tree, 'learn.viewStack');
  expect(tree.root.findAll((node) => node.props.snapToInterval).length).toBe(0);
});

it('offers only the worksheet in the ⋮ menu, and the cards keep their word', async () => {
  mockRows.push(learningRow());
  const tree = await renderLearn();
  await pressTab(tree, 'learn.stageLearningTab');
  await pressLabel(tree, 'learn.viewCards');
  await pressLabel(tree, 'learn.moreOptions');
  const items = tree.root.findAll((node) => node.props.accessibilityRole === 'menuitem' && typeof node.props.onPress === 'function');
  expect(items).toHaveLength(1);
  expect(textOf(tree)).toContain('learn.menuWorksheet');
  expect(textOf(tree)).not.toContain('learn.menuHideWords');
  expect(textOf(tree)).toContain('정직');
  expect(textOf(tree)).not.toContain('writing.tapToReveal');
});

it('picks words with a long press: an icon-only close, the count on one line', async () => {
  mockRows.push(learningRow());
  const tree = await renderLearn();
  await pressTab(tree, 'learn.stageLearningTab');
  await pressLabel(tree, 'learn.viewStack');
  const card = tree.root.findAll((node) => typeof node.props.onLongPress === 'function'
    && String(node.props.accessibilityLabel || '').startsWith('정직'))[0];
  await act(async () => card.props.onLongPress());
  const close = tree.root.findAll((node) => node.props.accessibilityLabel === 'common.cancel'
    && typeof node.props.onPress === 'function');
  expect(close.length).toBeGreaterThan(0);
  expect(textOf(tree)).not.toContain('common.cancel');
  const count = tree.root.findAll((node) => node.type === 'Text'
    && [].concat(node.props.children).join('').startsWith('common.selected'))[0];
  expect(count.props.numberOfLines).toBe(1);
});

it('opens a worksheet of the tab’s words from the ⋮ menu', async () => {
  const { worksheetHtmlFor } = require('../../services/worksheetExport');
  worksheetHtmlFor.mockClear();
  mockRows.push(row({}));
  const tree = await renderLearn();
  await pressLabel(tree, 'learn.moreOptions');
  const worksheet = tree.root.findAll((node) => node.props.testID === 'learn-menu-worksheet' && typeof node.props.onPress === 'function')[0];
  await act(async () => worksheet.props.onPress());
  expect(textOf(tree)).toContain('writing.printWorksheet');
  expect(textOf(tree)).toContain('worksheet.savePdf');
  const call = worksheetHtmlFor.mock.calls.at(-1)[0];
  expect(call.words.map((word) => word.word)).toEqual(['정직']);
  expect(call.size).toBe('medium');
});

it('shows a Chinese word’s pinyin with its meaning on the row', async () => {
  mockRows.push(row({ word: '学习', hanja: null, def: 'to study', language: 'zh', ipa: 'xué xí' }));
  const tree = await renderLearn();
  expect(textOf(tree)).toContain('xué xí  to study');
});

it('gives no pinyin to Korean and English rows', () => {
  const { getRowPinyin } = require('../Learn');
  expect(getRowPinyin({ word: '学习', language: 'zh', pinyin: 'xué xí' })).toBe('xué xí');
  expect(getRowPinyin({ word: '정직', language: 'ko' })).toBe('');
  expect(getRowPinyin({ word: 'cumber', language: 'en', ipa: '/ˈkʌmbə/' })).toBe('');
});

it('keeps reading the current book, or opens the shelf when this language has none', async () => {
  const navigation = { navigate: jest.fn() };
  let tree;
  await act(async () => {
    tree = renderer.create(withSafeArea(<Learn navigation={navigation} user={null} hasCurrentBook={false} />));
  });
  mounted.push(tree);
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  await pressTab(tree, 'learn.keepReading');
  expect(navigation.navigate).toHaveBeenCalledWith('Home');

  const reading = await renderLearn(navigation);
  navigation.navigate.mockClear();
  await pressTab(reading, 'learn.keepReading');
  expect(navigation.navigate).toHaveBeenCalledWith('Read', { returnTo: 'Learn' });
});

// A due row opens its word on the second touch (the first shows the meaning).
const openRow = async (tree, index = 0) => {
  const press = tree.root.findAll((node) => typeof node.props.onPressIn === 'function'
    && Array.isArray(node.props.accessibilityActions))[index];
  await act(async () => press.props.onPressIn());
  await act(async () => press.props.onPressIn());
  await act(async () => press.props.onPress());
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
};

it('puts the most useful words first, or the newest when picked in the menu', async () => {
  const AsyncStorage = require('@react-native-async-storage/async-storage');
  mockRows.push(row({}));
  mockRows.push(row({ word: '사람', hanja: null, def: 'person', created_at: new Date(Date.now() - 5 * day).toISOString() }));
  Database.getWordDifficulties.mockResolvedValueOnce({
    정직: { difficulty: 1.2, isFallback: false, details: { zipf: 3.1 } },
    사람: { difficulty: -2.5, isFallback: false, details: { zipf: 6.2 } },
  });
  const tree = await renderLearn();
  const order = () => {
    const text = textOf(tree);
    return text.indexOf('사람') < text.indexOf('정직') ? ['사람', '정직'] : ['정직', '사람'];
  };
  const sortRow = (key) => tree.root.findAll((node) => node.props.testID === `learn-menu-${key}`
    && typeof node.props.onPress === 'function')[0];
  expect(order()).toEqual(['사람', '정직']);
  // The order is picked in the ⋮ menu, not above the list.
  expect(textOf(tree)).not.toContain('learn.sortRecent');
  await pressLabel(tree, 'learn.moreOptions');
  expect(sortRow('useful').props.accessibilityState).toEqual({ checked: true });
  expect(sortRow('recent').props.accessibilityState).toEqual({ checked: false });
  await act(async () => sortRow('recent').props.onPress());
  expect(order()).toEqual(['정직', '사람']);
  expect(AsyncStorage.setItem).toHaveBeenCalledWith('@learn/today-sort', 'recent');
});

it('offers no order on the tabs that go by when a word is due', async () => {
  mockRows.push(learningRow());
  const tree = await renderLearn();
  await pressTab(tree, 'learn.stageLearningTab');
  await pressLabel(tree, 'learn.moreOptions');
  expect(textOf(tree)).toContain('learn.menuWorksheet');
  expect(textOf(tree)).not.toContain('learn.sortUseful');
});

it('opens a word on the sentence it was first met in, translated, the word marked in both', async () => {
  const { fetchWordHook } = require('../../services/api/wordHooks');
  fetchWordHook.mockImplementation(async ({ kind }) => (kind === 'sentence'
    ? { translation: 'Honesty is the best policy.', word_in_sentence: '정직은', word_in_translation: 'Honesty' }
    : { tricks: [{ type: 'sound', text: '정직 sounds like "jung-jik": a judge sticks to the truth.' }] }));
  Database.getVocabContexts.mockResolvedValueOnce([
    { sentence: '그는 정직하게 말했다.', sourceBookTitle: '책', seenAt: new Date().toISOString() },
    { sentence: '정직은 최선의 방책이다.', sourceBookTitle: '책', seenAt: new Date(Date.now() - 3 * day).toISOString() },
  ]);
  mockRows.push(row({}));
  const tree = await renderLearn();
  await openRow(tree);
  const text = textOf(tree);
  expect(text).toContain('learn.hooks.firstMet');
  // The oldest sentence is the first met; the newer one stays in the list below.
  expect(text).toContain('정직은 최선의 방책이다.');
  expect(text).toContain('Honesty is the best policy.');
  expect(text).toContain('그는 정직하게 말했다.');
  expect(fetchWordHook).toHaveBeenCalledWith(expect.objectContaining({
    kind: 'sentence', word: '정직', sentence: '정직은 최선의 방책이다.', bookLanguage: 'ko',
  }));
  // The word is its own (red) piece of each sentence.
  const markTexts = tree.root.findAll((node) => node.type === 'Text' && typeof node.props.children === 'string'
    && ['정직은', 'Honesty'].includes(node.props.children) && node.props.style);
  expect(markTexts.map((node) => node.props.children).sort()).toEqual(['Honesty', '정직은']);

  // A memory trick on request, cleared with ✕.
  const trickButton = tree.root.findAll((node) => node.props.testID === 'learn-hook-trick'
    && typeof node.props.onPress === 'function')[0];
  await act(async () => trickButton.props.onPress());
  expect(textOf(tree)).toContain('a judge sticks to the truth');
  const clear = tree.root.findAll((node) => node.props.testID === 'learn-hook-clear'
    && typeof node.props.onPress === 'function')[0];
  await act(async () => clear.props.onPress());
  expect(textOf(tree)).not.toContain('a judge sticks to the truth');
});

it('slides a word over the list and keeps the list under it', async () => {
  mockRows.push(row({}));
  const tree = await renderLearn();
  const open = swipeRows(tree)[0].props;
  await act(async () => { open.onPressIn(); });
  await act(async () => { open.onPress(); });
  // A first touch shows the meaning, a second opens the word.
  await act(async () => { swipeRows(tree)[0].props.onPressIn(); });
  await act(async () => { swipeRows(tree)[0].props.onPress(); });
  expect(textOf(tree)).toContain('learn.nextReview');
  expect(textOf(tree)).toContain('learn.sectionNew');
  expect(swipeRows(tree).length).toBeGreaterThan(0);
  await pressLabel(tree, 'learn.backToLearn');
  expect(textOf(tree)).not.toContain('learn.nextReview');
});

it('asks in its own dialog before deleting a word, and only then deletes', async () => {
  const { getDialog, cancelDialog, confirmDialog } = require('../../services/dialog');
  Database.removeData.mockClear();
  mockRows.push(row({}));
  const tree = await renderLearn();
  await act(async () => { swipeRows(tree)[0].props.onPressIn(); });
  await act(async () => { swipeRows(tree)[0].props.onPressIn(); });
  await act(async () => { swipeRows(tree)[0].props.onPress(); });
  await pressLabel(tree, 'common.delete');
  expect(getDialog()).toMatchObject({ title: 'learn.deleteSavedWordTitle', destructive: true });
  await act(async () => { cancelDialog(); });
  expect(Database.removeData).not.toHaveBeenCalled();
  await pressLabel(tree, 'common.delete');
  mockRows.length = 0;
  await act(async () => { confirmDialog(); });
  expect(Database.removeData).toHaveBeenCalledTimes(1);
  expect(textOf(tree)).toContain('learn.emptyTitle');
  expect(textOf(tree)).not.toContain('learn.nextReview');
});

it('does not call the list empty before the words have been read', async () => {
  let finish;
  Database.viewData.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
  const tree = await renderLearn();
  expect(textOf(tree)).not.toContain('learn.emptyTitle');
  await act(async () => { finish([]); });
  expect(textOf(tree)).toContain('learn.emptyTitle');
  Database.viewData.mockImplementation(() => Promise.resolve(mockRows));
});
