import { memo } from 'react';
import { Pressable, Text, TouchableOpacity, View } from 'react-native';
import { Feather, MaterialCommunityIcons, MaterialIcons } from '@expo/vector-icons';
import { spacing } from '../../theme';
import Glass from '../ui/Glass';

// Building blocks of the reader top bar, shared by the book reader
// (screens/Read.js) and the song reader so both headers look the same.
// Styles come from createReaderChromeStyles (readerChromeStyles.js).
// Each piece is its own glass, floating over the page (the "reader" target).

const HIT_SLOP = { top: 2, bottom: 2, left: 2, right: 2 };

export const ReaderHeaderBar = ({ styles, topInset = 0, children }) => (
    <View pointerEvents="box-none" style={[styles.headerBar, { paddingTop: topInset + spacing.xs }]}>
        {children}
    </View>
);

/** The icons at the header's right end, on one piece of glass. */
export const ReaderHeaderGroup = ({ styles, children }) => (
    <Glass group="reader" style={styles.headerGroup}>{children}</Glass>
);

export const ReaderBackButton = memo(({ styles, themeColors, onPress, accessibilityLabel }) => (
    <Glass group="reader" style={styles.headerBack}>
        <TouchableOpacity
            style={styles.headerBackButton}
            onPress={onPress}
            hitSlop={HIT_SLOP}
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel}
        >
            <Feather name="chevron-left" size={22} color={themeColors.inkSlate} />
        </TouchableOpacity>
    </Glass>
));
ReaderBackButton.displayName = 'ReaderBackButton';

export const ReaderCheckpointButton = memo(({
    styles,
    themeColors,
    active,
    onPress,
    onLongPress,
    accessibilityLabel,
}) => (
    <TouchableOpacity
        style={styles.headerIconButton}
        onPress={onPress}
        onLongPress={onLongPress}
        accessibilityRole="button"
        accessibilityState={{ selected: !!active }}
        accessibilityLabel={accessibilityLabel}
    >
        {active ? (
            <MaterialCommunityIcons name="bookmark" size={22} color={themeColors.inkSlate} />
        ) : (
            <Feather name="bookmark" size={22} color={themeColors.inkSlate} />
        )}
    </TouchableOpacity>
));
ReaderCheckpointButton.displayName = 'ReaderCheckpointButton';

export const ReaderSavedWordsButton = memo(({ styles, themeColors, count = 0, onPress, accessibilityLabel }) => (
    <TouchableOpacity
        style={styles.savedButton}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
    >
        <MaterialCommunityIcons name="cards-outline" size={22} color={themeColors.inkSlate} />
        {count > 0 ? (
            <View style={styles.savedBadge}>
                <Text style={styles.savedBadgeText}>{count > 99 ? '99+' : count}</Text>
            </View>
        ) : null}
    </TouchableOpacity>
));
ReaderSavedWordsButton.displayName = 'ReaderSavedWordsButton';

export const ReaderFocusModeButton = memo(({ styles, themeColors, active, onPress, accessibilityLabel, style }) => (
    <TouchableOpacity
        style={[styles.headerIconButton, active && styles.headerIconButtonActive, style]}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityState={{ selected: !!active }}
        accessibilityLabel={accessibilityLabel}
    >
        {/* A camera's focus frame: one sentence, centered, the rest dimmed. */}
        <MaterialCommunityIcons name="image-filter-center-focus" size={23} color={themeColors.inkSlate} />
    </TouchableOpacity>
));
ReaderFocusModeButton.displayName = 'ReaderFocusModeButton';

export const ReaderListenButton = memo(({ styles, themeColors, active, onPress, accessibilityLabel, style }) => (
    <TouchableOpacity
        style={[styles.headerIconButton, active && styles.headerIconButtonActive, style]}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityState={{ selected: !!active }}
        accessibilityLabel={accessibilityLabel}
    >
        <Feather name="headphones" size={22} color={themeColors.inkSlate} />
    </TouchableOpacity>
));
ReaderListenButton.displayName = 'ReaderListenButton';

// Thin progress bar + percent. Fills the space between the left icon group
// (back, focus, listen) and the right-hand buttons (bookmark, menu),
// right-aligned; tapping opens the contents.
export const ReaderProgressButton = memo(({
    styles,
    fillWidth,
    label,
    disabled,
    onPress,
    accessibilityLabel,
}) => (
    <Pressable
        disabled={disabled}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityState={{ disabled: !!disabled }}
        accessibilityLabel={accessibilityLabel}
        style={({ pressed }) => ([
            styles.progressCluster,
            pressed && !disabled && styles.progressClusterPressed,
        ])}
    >
        <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: fillWidth }]} />
        </View>
        <Text numberOfLines={1} style={styles.progressLabel}>{label}</Text>
    </Pressable>
));
ReaderProgressButton.displayName = 'ReaderProgressButton';

// The book's title over the chapter being read, with a down chevron: it
// shows where you are and opens the contents. Fills the space between the
// back button and the right-hand buttons.
export const ReaderTitleButton = memo(({
    styles,
    themeColors,
    bookTitle,
    chapterTitle,
    open,
    disabled,
    onPress,
    accessibilityLabel,
}) => (
    <Glass group="reader" style={styles.titleGlass}>
        <Pressable
            disabled={disabled}
            onPress={onPress}
            accessibilityRole="button"
            accessibilityState={{ disabled: !!disabled, expanded: !!open }}
            accessibilityLabel={accessibilityLabel}
            style={({ pressed }) => ([
                styles.titleCluster,
                pressed && !disabled && styles.progressClusterPressed,
            ])}
        >
            {/* A one-chapter book names its chapter after itself: say it once. */}
            {bookTitle && bookTitle !== chapterTitle ? (
                <Text numberOfLines={1} style={styles.titleBook}>{bookTitle}</Text>
            ) : null}
            <View style={styles.titleChapterRow}>
                <Text numberOfLines={1} style={styles.titleChapter}>{chapterTitle}</Text>
                {disabled ? null : (
                    <Feather
                        name={open ? 'chevron-up' : 'chevron-down'}
                        size={17}
                        color={themeColors.textTertiary}
                        style={styles.titleChevron}
                    />
                )}
            </View>
        </Pressable>
    </Glass>
));
ReaderTitleButton.displayName = 'ReaderTitleButton';

export const ReaderFullscreenButton = memo(({ styles, themeColors, onPress, accessibilityLabel }) => (
    <TouchableOpacity
        style={styles.headerIconButton}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
    >
        <Feather name="maximize" size={22} color={themeColors.inkSlate} />
    </TouchableOpacity>
));
ReaderFullscreenButton.displayName = 'ReaderFullscreenButton';

export const ReaderMenuButton = memo(({ styles, themeColors, open, onPress, accessibilityLabel }) => (
    <TouchableOpacity
        style={[styles.settingsButton, open && styles.headerIconButtonActive]}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityState={{ expanded: !!open }}
        accessibilityLabel={accessibilityLabel}
    >
        <Feather name="menu" size={22} color={themeColors.inkSlate} />
    </TouchableOpacity>
));
ReaderMenuButton.displayName = 'ReaderMenuButton';

export default ReaderHeaderBar;
