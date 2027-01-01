import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Text } from 'react-native';

// The reader's shared finish: the message bar (one at a time, drawn by the
// newest host), the confirm dialog, the bottom sheet's ways out, and rows
// that fold with the switch above them.

jest.mock('@expo/vector-icons', () => {
  const icon = () => null;
  return { Feather: icon, MaterialIcons: icon, MaterialCommunityIcons: icon };
}, { virtual: true });
jest.mock('../../hooks/useTranslation', () => ({
  useTranslation: () => ({ t: (key) => key, language: 'en' }),
}));
// Every panel here is dragged through the responder it was created with.
const mockResponders = [];
jest.mock('react-native/Libraries/Interaction/PanResponder', () => ({
  __esModule: true,
  default: {
    create: (config) => {
      mockResponders.push(config);
      return { panHandlers: {} };
    },
  },
}));

const { createTheme } = require('../../theme/tokens');
const { hideMessage, showMessage } = require('../../services/messageBar');
const MessageBarHost = require('../ui/MessageBar').default;
const BottomSheet = require('../ui/BottomSheet').default;
const Fold = require('../ui/Fold').default;

jest.setTimeout(30000);
const colors = createTheme(false);
const insets = { top: 24, bottom: 16, left: 0, right: 0 };

const render = async (element) => {
  let tree;
  await act(async () => { tree = renderer.create(element); });
  return tree;
};
const shows = (tree, text) => tree.root.findAllByType(Text).some((node) => node.props.children === text);
const byTestId = (tree, testID) => tree.root.findAll(
  (node) => node.props.testID === testID && typeof node.props.onPress === 'function'
)[0];

beforeEach(() => {
  jest.useFakeTimers();
  mockResponders.length = 0;
});
afterEach(async () => {
  await act(async () => { hideMessage(); });
  jest.useRealTimers();
});

describe('message bar', () => {
  it('shows the newest message, then goes by itself', async () => {
    const tree = await render(<MessageBarHost colors={colors} />);
    await act(async () => { showMessage({ text: 'one' }); });
    await act(async () => { showMessage({ text: 'two' }); });
    expect(shows(tree, 'one')).toBe(false);
    expect(shows(tree, 'two')).toBe(true);
    await act(async () => { jest.advanceTimersByTime(5000); });
    await act(async () => { jest.advanceTimersByTime(1000); });
    expect(shows(tree, 'two')).toBe(false);
    await act(async () => tree.unmount());
  });

  it('runs its action once and closes', async () => {
    const onAction = jest.fn();
    const tree = await render(<MessageBarHost colors={colors} />);
    await act(async () => { showMessage({ text: 'no voice', actionLabel: 'Download', onAction }); });
    await act(async () => {
      tree.root.findAll((node) => node.props.accessibilityLabel === 'Download' && node.props.onPress)[0].props.onPress();
    });
    expect(onAction).toHaveBeenCalledTimes(1);
    await act(async () => { jest.advanceTimersByTime(1000); });
    expect(shows(tree, 'no voice')).toBe(false);
    await act(async () => tree.unmount());
  });

  it('is drawn by the last active host only', async () => {
    const App = ({ sheet, reader = true }) => (
      <>
        <MessageBarHost key="app" colors={colors} bottom={1} />
        <MessageBarHost key="reader" colors={colors} bottom={2} active={reader} />
        {sheet ? <MessageBarHost key="sheet" colors={colors} bottom={3} /> : null}
      </>
    );
    const drawnBy = (tree) => tree.root.findAllByType(MessageBarHost.type)
      .filter((host) => host.findAllByType(Text).length > 0)
      .map((host) => host.props.bottom);
    const tree = await render(<App sheet />);
    await act(async () => { showMessage({ text: 'hello', duration: 60000 }); });
    expect(drawnBy(tree)).toEqual([3]);
    await act(async () => { tree.update(<App sheet={false} />); });
    await act(async () => { jest.advanceTimersByTime(1000); });
    expect(drawnBy(tree)).toEqual([2]);
    await act(async () => { tree.update(<App sheet={false} reader={false} />); });
    await act(async () => { jest.advanceTimersByTime(1000); });
    expect(drawnBy(tree)).toEqual([1]);
    await act(async () => tree.unmount());
  });
});

describe('bottom sheet', () => {
  const mount = async (onClose) => {
    const tree = await render(
      <BottomSheet visible onClose={onClose} colors={colors} insets={insets} top={<Text>Title</Text>}>
        <Text>Body</Text>
      </BottomSheet>
    );
    const drag = mockResponders[0];
    return { tree, drag };
  };

  it('closes on a long or a fast drag down, and not on a short one', async () => {
    const onClose = jest.fn();
    const { tree, drag } = await mount(onClose);
    await act(async () => { drag.onPanResponderRelease({}, { dy: 30, vy: 0.1 }); });
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => { drag.onPanResponderRelease({}, { dy: 300, vy: 0.1 }); });
    expect(onClose).toHaveBeenCalledTimes(1);
    await act(async () => { drag.onPanResponderRelease({}, { dy: 30, vy: 1.2 }); });
    expect(onClose).toHaveBeenCalledTimes(2);
    await act(async () => { drag.onPanResponderRelease({}, { dy: -300, vy: -2 }); });
    expect(onClose).toHaveBeenCalledTimes(2);
    await act(async () => tree.unmount());
  });

  it('leaves sideways drags alone', async () => {
    const { tree, drag } = await mount(jest.fn());
    // Inside a Modal only a view that claims the touch as it lands gets its moves.
    expect(drag.onStartShouldSetPanResponder()).toBe(true);
    expect(drag.onMoveShouldSetPanResponder({}, { dx: 40, dy: 10 })).toBe(false);
    expect(drag.onMoveShouldSetPanResponder({}, { dx: 2, dy: 12 })).toBe(true);
    await act(async () => tree.unmount());
  });

  it('stays up while it goes, then unmounts', async () => {
    const sheet = (visible) => (
      <BottomSheet visible={visible} onClose={() => {}} colors={colors} insets={insets} top={null}>
        <Text>Body</Text>
      </BottomSheet>
    );
    const tree = await render(sheet(true));
    await act(async () => { tree.update(sheet(false)); });
    expect(shows(tree, 'Body')).toBe(true);
    await act(async () => { jest.advanceTimersByTime(1000); });
    expect(tree.toJSON()).toBeNull();
  });
});

describe('fold', () => {
  it('mounts its content only while open or closing', async () => {
    const fold = (open) => <Fold open={open}><Text>Row</Text></Fold>;
    const tree = await render(fold(false));
    expect(shows(tree, 'Row')).toBe(false);
    await act(async () => { tree.update(fold(true)); });
    expect(shows(tree, 'Row')).toBe(true);
    await act(async () => { tree.update(fold(false)); });
    expect(shows(tree, 'Row')).toBe(true);
    await act(async () => { jest.advanceTimersByTime(1000); });
    expect(shows(tree, 'Row')).toBe(false);
  });
});
