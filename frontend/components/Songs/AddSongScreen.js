import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Keyboard,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fontFamilies, Motion, Spacing, useTheme } from '../../theme';
import LoadingDots from '../shared/LoadingDots';
import Appear from '../ui/Appear';
import DialogHost from '../ui/DialogHost';
import FullScreenModal from '../ui/FullScreenModal';
import Placeholder from '../ui/Placeholder';
import { useTranslation } from '../../hooks/useTranslation';
import { localizeStoredPlaceholder } from '../../i18n/userFacing';
import { searchSongs } from '../../services/api/songSearch';
import LyricWebSearch from './LyricWebSearch';

// Adding a song: search by title, artist or a line of the lyrics, and one tap
// on a result adds it and opens it playing (`onAdd(result)`). A song already
// in the library says so and opens instead. When nothing is found the web is
// the way on: the reader highlights the title, artist and lyrics on a page
// (LyricWebSearch), and its "Add & play" goes through the same `onAdd`.
// Nothing is typed in or edited by hand.
//
// `palette` is the Home screen's colours (createHomeColors).

const IDLE = { query: '', results: [], status: 'idle' };
// The lyrics provider rate-limits, and a keystroke is not a query.
const SEARCH_DEBOUNCE_MS = 600;
// The shape of the first results on their way.
const WAITING_ROWS = ['62%', '46%', '54%'];
// An answer that comes straight away never shows them.
const WAITING_DELAY_MS = 200;

const AddSongScreen = ({ visible, language, palette, isInLibrary, onClose, onAdd }) => {
    const { t } = useTranslation();
    const { colors: themeColors } = useTheme();
    const insets = useSafeAreaInsets();
    const styles = useMemo(() => createStyles(palette), [palette]);
    const [songSearch, setSongSearch] = useState(IDLE);
    const [showLyricWebSearch, setShowLyricWebSearch] = useState(false);
    const inputRef = useRef(null);
    const timerRef = useRef(null);
    const requestRef = useRef(0);

    const clearTimer = () => {
        if (timerRef.current) {
            clearTimeout(timerRef.current);
            timerRef.current = null;
        }
    };

    // Each visit starts from an empty search.
    useEffect(() => {
        if (!visible) return;
        clearTimer();
        requestRef.current += 1;
        setSongSearch(IDLE);
        setShowLyricWebSearch(false);
    }, [visible]);

    useEffect(() => () => clearTimer(), []);

    const handleSongSearchChange = useCallback((query) => {
        clearTimer();
        const trimmed = query.trim();
        if (trimmed.length < 2) {
            requestRef.current += 1;
            setSongSearch({ query, results: [], status: 'idle' });
            return;
        }
        setSongSearch((prev) => ({ ...prev, query, status: 'loading' }));
        timerRef.current = setTimeout(async () => {
            const requestId = ++requestRef.current;
            try {
                const found = await searchSongs({ query: trimmed, language });
                if (requestId !== requestRef.current) return;
                // A result without lyrics (an instrumental) has nothing to read.
                const results = found.filter((song) => String(song?.lyrics || '').trim());
                setSongSearch((prev) => ({ ...prev, results, status: 'done' }));
            } catch (error) {
                if (requestId !== requestRef.current) return;
                console.warn('[AddSongScreen] song search failed:', error?.message ?? error);
                setSongSearch((prev) => ({ ...prev, results: [], status: 'error' }));
            }
        }, SEARCH_DEBOUNCE_MS);
    }, [language]);

    // The last results stay while the next ones are looked up.
    const hasResults = songSearch.results.length > 0;

    return (
        <FullScreenModal
            visible={visible}
            onClose={onClose}
            onShown={() => inputRef.current?.focus()}
            style={[styles.songEditorScreen, { paddingTop: insets.top }]}
        >
            <View style={styles.songEditorHeader}>
                <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel={t('common.cancel')}
                    activeOpacity={Motion.pressedOpacity}
                    onPress={onClose}
                    style={styles.songEditorClose}
                >
                    <Feather name="x" size={22} color={palette.accent} />
                </TouchableOpacity>
                <Text style={styles.songEditorTitle} accessibilityRole="header" numberOfLines={1}>
                    {t('home.writeSong')}
                </Text>
            </View>

            <KeyboardAvoidingView
                style={styles.songEditorBody}
                // The way to the web stays above the keyboard.
                behavior="padding"
            >
                <View style={styles.songSearchRow}>
                    <Feather name="search" size={18} color={palette.tertiary} />
                    <TextInput
                        ref={inputRef}
                        value={songSearch.query}
                        onChangeText={handleSongSearchChange}
                        style={styles.songSearchInput}
                        placeholder={t('home.songSearchPlaceholder')}
                        placeholderTextColor={palette.faint}
                        accessibilityLabel={t('home.songSearchPlaceholder')}
                        returnKeyType="search"
                        autoCorrect={false}
                        // On Android the field is focused when the screen has come up.
                        autoFocus={Platform.OS === 'ios'}
                        multiline={false}
                        numberOfLines={1}
                    />
                    {songSearch.status === 'loading' ? (
                        <LoadingDots size={5} gap={4} color={palette.secondary} accessibilityLabel={t('common.loading')} />
                    ) : null}
                </View>
                {songSearch.status === 'idle' ? (
                    <Text style={styles.songSearchNotice}>{t('home.songSearchHint')}</Text>
                ) : null}
                {songSearch.status === 'loading' && !hasResults ? (
                    <Appear key="waiting" delay={WAITING_DELAY_MS} style={styles.songSearchResults}>
                        {WAITING_ROWS.map((width, index) => (
                            <View
                                key={width}
                                style={[
                                    styles.songSearchResult,
                                    index === WAITING_ROWS.length - 1 && styles.songSearchResultLast,
                                ]}
                            >
                                <View style={styles.songSearchResultText}>
                                    <Placeholder colors={themeColors} width={width} height={14} />
                                    <Placeholder colors={themeColors} width="34%" height={11} style={styles.waitingMeta} />
                                </View>
                            </View>
                        ))}
                    </Appear>
                ) : null}
                {hasResults ? (
                    <Appear style={styles.songSearchResults}>
                        <ScrollView
                            keyboardShouldPersistTaps="handled"
                            nestedScrollEnabled
                        >
                            {songSearch.results.map((song, index) => {
                                const inLibrary = isInLibrary?.(song) ?? false;
                                return (
                                    <TouchableOpacity
                                        key={song.id}
                                        style={[
                                            styles.songSearchResult,
                                            index === songSearch.results.length - 1 && styles.songSearchResultLast,
                                        ]}
                                        onPress={() => onAdd?.(song)}
                                        activeOpacity={Motion.pressedOpacity}
                                        accessibilityRole="button"
                                        accessibilityLabel={`${song.title}, ${inLibrary ? t('home.songSearchOpen') : t('home.songSearchAdd')}`}
                                    >
                                        <View style={styles.songSearchResultText}>
                                            <Text style={styles.songSearchResultTitle} numberOfLines={1}>{song.title}</Text>
                                            <Text style={styles.songSearchResultMeta} numberOfLines={1}>
                                                {[localizeStoredPlaceholder(song.artist, t), song.album].filter(Boolean).join(' · ')}
                                            </Text>
                                            {song.matchedLine ? (
                                                // Found by a line of its lyrics: the line, so the reader sees why.
                                                <Text style={styles.songSearchResultLine} numberOfLines={1}>
                                                    {`“${song.matchedLine}”`}
                                                </Text>
                                            ) : null}
                                        </View>
                                        {inLibrary ? (
                                            <Text style={styles.songSearchResultOwned}>{t('home.songSearchOpen')}</Text>
                                        ) : (
                                            <View style={styles.songSearchResultPlay}>
                                                <Feather name="play" size={15} color={palette.onAccent} />
                                            </View>
                                        )}
                                    </TouchableOpacity>
                                );
                            })}
                        </ScrollView>
                    </Appear>
                ) : null}
                {songSearch.status === 'done' && songSearch.results.length === 0 ? (
                    <Text style={styles.songSearchNotice}>
                        {t('home.songSearchNoMatch', { query: songSearch.query.trim() })}
                    </Text>
                ) : null}
                {songSearch.status === 'error' ? (
                    <Text style={styles.songSearchNotice}>{t('home.songSearchFailed')}</Text>
                ) : null}
                {hasResults || songSearch.status === 'done' || songSearch.status === 'error' ? (
                    // Not in the results: find it on the web and take the
                    // title, artist and lyrics from the page.
                    <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={t('home.songWebSearch')}
                        activeOpacity={Motion.pressedOpacity}
                        onPress={() => {
                            Keyboard.dismiss();
                            setShowLyricWebSearch(true);
                        }}
                        style={[
                            styles.songWebSearchButton,
                            songSearch.results.length === 0 && styles.songWebSearchButtonProminent,
                        ]}
                    >
                        <Feather name="globe" size={16} color={palette.accent} />
                        <Text style={styles.songWebSearchText}>{t('home.songWebSearch')}</Text>
                    </TouchableOpacity>
                ) : null}
            </KeyboardAvoidingView>
            <LyricWebSearch
                visible={showLyricWebSearch}
                query={songSearch.query.trim()}
                language={language}
                onClose={() => setShowLyricWebSearch(false)}
                onAdd={onAdd}
            />
            <DialogHost colors={themeColors} active={visible} inline />
        </FullScreenModal>
    );
};

const createStyles = (palette) => StyleSheet.create({
    songEditorScreen: {
        backgroundColor: palette.bg,
    },
    songEditorHeader: {
        minHeight: 56,
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.md,
        paddingLeft: Spacing.xl,
        paddingRight: Spacing.xl3,
        paddingTop: Spacing.sm,
    },
    songEditorClose: {
        width: 44,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
    },
    songEditorTitle: {
        flex: 1,
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 17,
        lineHeight: 22,
        color: palette.text,
    },
    songEditorBody: {
        flex: 1,
        paddingHorizontal: Spacing.xl3,
        paddingTop: Spacing.xl,
    },
    songSearchRow: {
        height: 48,
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.lg,
        paddingHorizontal: Spacing.xl2,
        borderWidth: 1,
        borderColor: palette.border,
        borderRadius: 14,
        backgroundColor: palette.surface,
    },
    songSearchInput: {
        flex: 1,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 15,
        lineHeight: 20,
        color: palette.text,
        paddingVertical: 0,
        includeFontPadding: false,
    },
    songWebSearchButton: {
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
        gap: 6,
        paddingVertical: 8,
        marginVertical: Spacing.md,
    },
    // No result: the web is the way on, so it reads as a button.
    songWebSearchButtonProminent: {
        alignSelf: 'stretch',
        justifyContent: 'center',
        height: 48,
        borderWidth: 1,
        borderColor: palette.accent,
        borderRadius: 14,
    },
    songWebSearchText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 14,
        color: palette.accent,
    },
    songSearchResults: {
        flexGrow: 0,
        flexShrink: 1,
        marginTop: Spacing.md,
        borderWidth: 1,
        borderColor: palette.border,
        borderRadius: 14,
        backgroundColor: palette.surface,
    },
    songSearchResult: {
        minHeight: 56,
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.lg,
        paddingHorizontal: Spacing.xl2,
        paddingVertical: Spacing.lg,
        borderBottomWidth: 1,
        borderBottomColor: palette.divider,
    },
    waitingMeta: {
        marginTop: 8,
    },
    songSearchResultLast: {
        borderBottomWidth: 0,
    },
    songSearchResultText: {
        flex: 1,
    },
    songSearchResultPlay: {
        width: 32,
        height: 32,
        borderRadius: 16,
        alignItems: 'center',
        justifyContent: 'center',
        paddingLeft: 2,
        backgroundColor: palette.accent,
    },
    songSearchResultOwned: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 13,
        color: palette.secondary,
    },
    songSearchResultTitle: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 15,
        lineHeight: 20,
        color: palette.text,
    },
    songSearchResultMeta: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: palette.sub,
        marginTop: 2,
    },
    songSearchResultLine: {
        fontFamily: fontFamilies.sansRegular,
        fontStyle: 'italic',
        fontSize: 13,
        lineHeight: 18,
        color: palette.secondary,
        marginTop: 2,
    },
    songSearchNotice: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: palette.sub,
        marginTop: Spacing.md,
        paddingHorizontal: Spacing.xs,
    },
});

export default AddSongScreen;
