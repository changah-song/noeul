import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Text, TextInput } from 'react-native';

// Home's shared finish: the app's own questions in place of system pop-ups,
// a page that slides over the shelf without unmounting it, the shelf's tabs,
// and its sheets.

jest.mock('@expo/vector-icons', () => {
  const icon = () => null;
  return { Feather: icon, MaterialIcons: icon, MaterialCommunityIcons: icon, Ionicons: icon };
}, { virtual: true });
jest.mock('../../hooks/useTranslation', () => ({
  useTranslation: () => ({ t: (key) => key, language: 'en' }),
}));
jest.mock('@react-navigation/native', () => ({ useFocusEffect: (effect) => require('react').useEffect(effect, [effect]) }));
jest.mock('react-native-safe-area-context', () => {
  const insets = { top: 24, bottom: 16, left: 0, right: 0 };
  return {
    useSafeAreaInsets: () => insets,
    SafeAreaView: ({ children }) => children,
  };
});

const { createTheme } = require('../../theme/tokens');
const { cancelDialog, getDialog, showDialog } = require('../../services/dialog');
const DialogHost = require('../ui/DialogHost').default;
const PageStack = require('../ui/PageStack').default;
const ShelfTabs = require('../Home/ShelfTabs').default;
const FolderSheet = require('../Home/FolderSheet').default;
const EditBookSheet = require('../Home/EditBookSheet').default;
const PdfCoverSheet = require('../Home/PdfCoverSheet').default;

jest.setTimeout(30000);
const colors = createTheme(false);

const render = async (element) => {
  let tree;
  await act(async () => { tree = renderer.create(element); });
  return tree;
};
const update = (tree, element) => act(async () => { tree.update(element); });
const settle = () => act(async () => { jest.advanceTimersByTime(1000); });
const shows = (tree, text) => tree.root.findAllByType(Text).some((node) => node.props.children === text);
const byTestId = (tree, testID) => tree.root.findAll(
  (node) => node.props.testID === testID && typeof node.props.onPress === 'function'
)[0];
const byLabel = (tree, label) => tree.root.findAll(
  (node) => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function'
)[0];
const press = (node) => act(async () => { node.props.onPress(); });

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  act(() => { while (cancelDialog()); });
  jest.useRealTimers();
});

describe('dialogs', () => {
  test('a question runs the answer picked, and only that one', async () => {
    const onConfirm = jest.fn();
    const onCancel = jest.fn();
    const tree = await render(<DialogHost colors={colors} inline />);
    const ask = () => act(async () => {
      showDialog({ title: 'Remove?', body: 'It goes.', cancelLabel: 'Keep', confirmLabel: 'Remove', onConfirm, onCancel });
    });
    await ask();
    expect(shows(tree, 'Remove?')).toBe(true);
    expect(shows(tree, 'It goes.')).toBe(true);
    await press(byTestId(tree, 'confirm-cancel'));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
    await settle();
    await ask();
    await press(byTestId(tree, 'confirm-accept'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(getDialog()).toBe(null);
  });

  test('a notice has one answer', async () => {
    const tree = await render(<DialogHost colors={colors} inline />);
    await act(async () => { showDialog({ title: 'No luck', confirmLabel: 'Close' }); });
    expect(byTestId(tree, 'confirm-cancel')).toBeUndefined();
    await press(byTestId(tree, 'confirm-accept'));
    await settle();
    expect(shows(tree, 'No luck')).toBe(false);
  });

  test('a second question waits for the first', async () => {
    const tree = await render(<DialogHost colors={colors} inline />);
    await act(async () => {
      showDialog({ title: 'First', confirmLabel: 'Close' });
      showDialog({ title: 'Second', confirmLabel: 'Close' });
    });
    expect(shows(tree, 'First')).toBe(true);
    expect(shows(tree, 'Second')).toBe(false);
    await press(byTestId(tree, 'confirm-accept'));
    expect(shows(tree, 'Second')).toBe(true);
  });

  test('is drawn once, by the newest open host', async () => {
    const hosts = (sheetOpen) => (
      <>
        <DialogHost colors={colors} inline />
        <DialogHost colors={colors} active={sheetOpen} inline />
      </>
    );
    const tree = await render(hosts(true));
    await act(async () => { showDialog({ title: 'Once', confirmLabel: 'Close' }); });
    const titles = () => tree.root.findAllByType(Text).filter((node) => node.props.children === 'Once').length;
    expect(titles()).toBe(1);
    await update(tree, hosts(false));
    await settle();
    expect(titles()).toBe(1);
  });
});

describe('PageStack', () => {
  const Shelf = ({ onMount }) => {
    React.useEffect(() => { onMount(); }, [onMount]);
    return <Text>shelf</Text>;
  };

  test('keeps the screen underneath, and the page until it has slid away', async () => {
    const onMount = jest.fn();
    const stack = (page, rest) => <PageStack page={page} {...rest}><Shelf onMount={onMount} /></PageStack>;
    const tree = await render(stack(null));
    expect(shows(tree, 'page')).toBe(false);
    await update(tree, stack(<Text>page</Text>));
    await settle();
    expect(shows(tree, 'page')).toBe(true);
    expect(shows(tree, 'shelf')).toBe(true);
    await update(tree, stack(null));
    expect(shows(tree, 'page')).toBe(true);
    await settle();
    expect(shows(tree, 'page')).toBe(false);
    expect(onMount).toHaveBeenCalledTimes(1);
  });

  test('drops the page at once when something covers it', async () => {
    const tree = await render(<PageStack page={<Text>page</Text>}><Text>shelf</Text></PageStack>);
    await update(tree, <PageStack page={null} leaveAtOnce><Text>shelf</Text></PageStack>);
    expect(shows(tree, 'page')).toBe(false);
  });
});

describe('the shelf', () => {
  test('tabs mark the one picked and call their own', async () => {
    const pick = jest.fn();
    const tabs = ['mine', 'free', 'songs'].map((id) => ({ id, label: id, onPress: () => pick(id) }));
    const tree = await render(<ShelfTabs tabs={tabs} activeId="mine" />);
    expect(byLabel(tree, 'mine').props.accessibilityState).toEqual({ selected: true });
    await press(byLabel(tree, 'songs'));
    expect(pick).toHaveBeenCalledWith('songs');
  });
});

describe('sheets', () => {
  const folders = [{ folder: { id: 'a', name: 'Novels' }, books: [{}, {}] }, { folder: { id: 'b', name: 'News' }, books: [] }];
  const folderSheet = (request, handlers = {}) => (
    <FolderSheet
      request={request}
      folders={folders}
      onClose={() => {}}
      onPickFolder={() => {}}
      onRemoveFromFolder={() => {}}
      onSubmitName={() => {}}
      {...handlers}
    />
  );

  test('filing a book: every folder, taking it out, and a new folder', async () => {
    const onPickFolder = jest.fn();
    const onSubmitName = jest.fn();
    const request = { mode: 'move', book: {}, bookTitle: 'Emma', currentFolderId: 'b' };
    const tree = await render(folderSheet(request, { onPickFolder, onSubmitName }));
    ['Emma', 'Novels', 'News', 'home.folderRemoveFrom'].forEach((text) => expect(shows(tree, text)).toBe(true));
    await act(async () => { tree.root.findByType(TextInput).props.onChangeText(' Poems '); });
    await press(byLabel(tree, 'common.save'));
    expect(onSubmitName).toHaveBeenCalledWith('Poems');
    // Its words stay as it slides away.
    await update(tree, folderSheet(null));
    expect(shows(tree, 'Emma')).toBe(true);
    await settle();
    expect(shows(tree, 'Emma')).toBe(false);
  });

  test('renaming starts from the name it has', async () => {
    const tree = await render(folderSheet({ mode: 'rename', folder: folders[0].folder }));
    expect(tree.root.findByType(TextInput).props.value).toBe('Novels');
  });

  test('editing a book keeps every field and button', async () => {
    const onSave = jest.fn();
    const tree = await render(
      <EditBookSheet
        visible
        draft={{ title: 'Emma', author: 'Austen', cover: 'x' }}
        onChangeDraft={() => {}}
        renderCover={() => <Text>cover</Text>}
        onPickCover={() => {}}
        onClose={() => {}}
        onSave={onSave}
      />
    );
    expect(tree.root.findAllByType(TextInput).map((node) => node.props.value)).toEqual(['Emma', 'Austen']);
    ['cover', 'home.changeCover', 'home.removeCover', 'common.cancel', 'common.save']
      .forEach((text) => expect(shows(tree, text)).toBe(true));
  });

  test('a PDF cover: closing it takes the first page', async () => {
    const onFirstPage = jest.fn();
    const tree = await render(
      <PdfCoverSheet
        prompt={{ title: 'Paper', pageCount: 9 }}
        pageInput="1"
        onChangePageInput={() => {}}
        onFirstPage={onFirstPage}
        onNoCover={() => {}}
        onUsePage={() => {}}
      />
    );
    ['home.pdfPageCount', 'home.useFirstPage', 'home.noCover', 'home.usePage']
      .forEach((text) => expect(shows(tree, text)).toBe(true));
    await press(byLabel(tree, 'home.useFirstPage'));
    expect(onFirstPage).toHaveBeenCalledTimes(1);
  });
});

test('the opening screen only shows tips that have words', () => {
  const source = require('fs').readFileSync(require.resolve('../shared/BookOpeningOverlay'), 'utf8');
  const { UI_TRANSLATIONS } = require('../../i18n/translations');
  const keys = source.match(/TIP_KEYS = \[([^\]]*)\]/)[1].match(/'([^']+)'/g).map((key) => key.slice(1, -1));
  expect(keys.length).toBeGreaterThan(5);
  Object.entries(UI_TRANSLATIONS).forEach(([language, words]) => {
    keys.forEach((key) => expect([language, key, typeof words[key]]).toEqual([language, key, 'string']));
  });
});

test('the calendar keeps seven days to a row at any width', async () => {
  const { StyleSheet } = require('react-native');
  const CalendarDrop = require('../Goal/CalendarDrop').default;
  const tree = await render(<CalendarDrop open days={{}} goalMinutes={20} onClose={() => {}} />);
  const widths = tree.root.findAll((node) => typeof node.type === 'string')
    .map((node) => StyleSheet.flatten(node.props.style)?.width)
    .filter((width) => typeof width === 'string' && width.endsWith('%') && parseFloat(width) < 50);
  expect(widths.length).toBeGreaterThan(34);
  // Room for each column to round up to the next third of a point.
  widths.forEach((width) => expect(parseFloat(width) * 7).toBeLessThan(100));
  await act(async () => { tree.unmount(); });
});

test('the top bar tells the calendar over the page when to open, and the calendar closes it', async () => {
  const { View } = require('react-native');
  const calendar = { current: { show: jest.fn() } };
  const AppTopBar = require('../shared/AppTopBar').default;
  const tree = await render(<View><AppTopBar ownerId="me" calendarRef={calendar} onProfilePress={() => {}} /></View>);
  const last = () => calendar.current.show.mock.lastCall[0];
  expect(last()).toMatchObject({ ownerId: 'me', open: false });
  const sun = () => tree.root.findAll((node) => node.props.accessibilityState?.expanded !== undefined && node.props.onPress)[0];
  await press(sun());
  expect(last().open).toBe(true);
  await act(async () => last().onClose());
  expect(last().open).toBe(false);
  await act(async () => { tree.unmount(); });
});
