import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    Modal,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import { WebView } from 'react-native-webview';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from '../../hooks/useTranslation';
import { useTheme } from '../../theme';
import { cancelDialog } from '../../services/dialog';
import DialogHost from '../ui/DialogHost';

// When the song search has nothing, the reader finds the song on the web: a
// Google search opens in this in-app browser, and they highlight the title,
// the artist and the lyrics on the page in turn, tapping the slot each one
// goes in (no copy, switch and paste). Once there is a title and lyrics,
// "Add & play" adds the song and opens it with its video playing.

const LYRICS_WORD = { ko: '가사', zh: '歌词', ja: '歌詞' };

export const lyricSearchUrl = (query, language) => {
    const words = [String(query || '').trim(), LYRICS_WORD[language] || 'lyrics']
        .filter(Boolean)
        .join(' ');
    return `https://www.google.com/search?q=${encodeURIComponent(words)}`;
};

// Hands the page's selected text back, tagged with what it is for; page text
// from inputs and textareas counts too, where getSelection() is empty.
const readSelection = (target) => `(function () {
  var text = '';
  try {
    text = String(window.getSelection ? window.getSelection() : '');
    var el = document.activeElement;
    if (!text && el && typeof el.value === 'string' && el.selectionEnd > el.selectionStart) {
      text = el.value.slice(el.selectionStart, el.selectionEnd);
    }
  } catch (e) {}
  window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'selection', target: ${JSON.stringify(target)}, text: text }));
})(); true;`;

export const SELECTION_TARGETS = ['title', 'artist', 'lyrics'];

// A title or an artist is one line: the selection's lines run together.
export const cleanNameSelection = (text) => String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);

export const cleanSelection = (text) => String(text || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const EMPTY_PICKS = { title: '', artist: '', lyrics: '' };

// What the lyrics slot shows: the lyrics' first line, so the reader sees
// which part of the page they took.
export const firstLyricLine = (lyrics) => String(lyrics || '')
    .split('\n')
    .map((line) => line.trim())
    .find(Boolean) || '';

const LyricWebSearch = ({ visible, query, language, onClose, onAdd }) => {
    const { t } = useTranslation();
    const { colors } = useTheme();
    const styles = useMemo(() => createStyles(colors), [colors]);
    const insets = useSafeAreaInsets();
    const webViewRef = useRef(null);
    const [loading, setLoading] = useState(true);
    const [canGoBack, setCanGoBack] = useState(false);
    const [picks, setPicks] = useState(EMPTY_PICKS);
    const source = useMemo(() => ({ uri: lyricSearchUrl(query, language) }), [language, query]);

    // Each visit starts with empty slots.
    useEffect(() => {
        if (visible) setPicks(EMPTY_PICKS);
    }, [visible]);

    const handleMessage = useCallback((event) => {
        let message;
        try {
            message = JSON.parse(event?.nativeEvent?.data || '{}');
        } catch (_error) {
            return;
        }
        if (message.type !== 'selection') return;
        const target = SELECTION_TARGETS.includes(message.target) ? message.target : 'lyrics';
        const text = target === 'lyrics' ? cleanSelection(message.text) : cleanNameSelection(message.text);
        if (!text) {
            Alert.alert(t('song.web.title'), t('song.web.selectFirst'));
            return;
        }
        setPicks((previous) => ({ ...previous, [target]: text }));
    }, [t]);

    const takeSelectionAs = useCallback((target) => {
        webViewRef.current?.injectJavaScript(readSelection(target));
    }, []);

    const canAdd = Boolean(picks.title && picks.lyrics);
    const slots = [
        { target: 'title', label: t('common.title'), value: picks.title },
        { target: 'artist', label: t('common.artist'), value: picks.artist },
        {
            target: 'lyrics',
            label: t('common.lyrics'),
            value: firstLyricLine(picks.lyrics),
        },
    ];

    return (
        <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={() => { if (!cancelDialog()) onClose(); }}>
            <View style={[styles.screen, { paddingTop: insets.top }]}>
                <View style={styles.header}>
                    <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={t('common.close')}
                        onPress={onClose}
                        style={styles.iconButton}
                    >
                        <Feather name="x" size={22} color={colors.inkSlate} />
                    </TouchableOpacity>
                    <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={t('common.back')}
                        accessibilityState={{ disabled: !canGoBack }}
                        disabled={!canGoBack}
                        onPress={() => webViewRef.current?.goBack()}
                        style={[styles.iconButton, !canGoBack && styles.disabled]}
                    >
                        <Feather name="chevron-left" size={22} color={colors.inkSlate} />
                    </TouchableOpacity>
                    <Text style={styles.title} numberOfLines={1}>{t('song.web.title')}</Text>
                    {loading ? <ActivityIndicator size="small" color={colors.inkSlate} /> : <View style={styles.spinnerSpace} />}
                </View>
                <WebView
                    ref={webViewRef}
                    source={source}
                    style={styles.webView}
                    onLoadStart={() => setLoading(true)}
                    onLoadEnd={() => setLoading(false)}
                    onNavigationStateChange={(state) => setCanGoBack(Boolean(state.canGoBack))}
                    onMessage={handleMessage}
                    // No pop-up windows: links that would open one load here.
                    setSupportMultipleWindows={false}
                    javaScriptEnabled
                    domStorageEnabled
                    allowsBackForwardNavigationGestures
                />
                <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
                    <Text style={styles.hint}>{t('song.web.slotHint')}</Text>
                    <View style={styles.slotRow}>
                        {slots.map(({ target, label, value }) => (
                            <TouchableOpacity
                                key={target}
                                accessibilityRole="button"
                                accessibilityLabel={`${t('song.web.useAs')} ${label}`}
                                accessibilityValue={value ? { text: value } : undefined}
                                onPress={() => takeSelectionAs(target)}
                                style={[styles.slot, value ? styles.slotFilled : null]}
                                activeOpacity={0.85}
                            >
                                <View style={styles.slotLabelRow}>
                                    {value ? <Feather name="check" size={13} color={colors.inkSlate} /> : null}
                                    <Text style={styles.slotLabel} numberOfLines={1}>{label}</Text>
                                </View>
                                <Text style={[styles.slotValue, !value && styles.slotEmpty]} numberOfLines={1}>
                                    {value || t('song.web.slotEmpty')}
                                </Text>
                            </TouchableOpacity>
                        ))}
                    </View>
                    <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={t('song.web.addAndPlay')}
                        accessibilityState={{ disabled: !canAdd }}
                        disabled={!canAdd}
                        onPress={() => onAdd?.({ ...picks })}
                        style={[styles.addButton, !canAdd && styles.addButtonDisabled]}
                        activeOpacity={0.85}
                    >
                        <Feather name="play" size={16} color={colors.readerPaper} />
                        <Text style={styles.addButtonText}>{t('song.web.addAndPlay')}</Text>
                    </TouchableOpacity>
                </View>
            </View>
            <DialogHost colors={colors} active={visible} inline />
        </Modal>
    );
};

const createStyles = (colors) => StyleSheet.create({
    screen: {
        flex: 1,
        backgroundColor: colors.readerPaper,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 8,
        paddingVertical: 6,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: colors.readerHairline,
    },
    iconButton: {
        width: 40,
        height: 40,
        alignItems: 'center',
        justifyContent: 'center',
    },
    disabled: {
        opacity: 0.35,
    },
    title: {
        flex: 1,
        fontSize: 16,
        fontWeight: '600',
        color: colors.inkSlate,
        marginLeft: 4,
    },
    spinnerSpace: {
        width: 20,
    },
    webView: {
        flex: 1,
    },
    footer: {
        paddingHorizontal: 16,
        paddingTop: 10,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: colors.readerHairline,
        backgroundColor: colors.readerPaper,
        gap: 8,
    },
    hint: {
        fontSize: 13,
        color: colors.readerMutedInk,
        textAlign: 'center',
    },
    slotRow: {
        flexDirection: 'row',
        gap: 8,
    },
    slot: {
        flex: 1,
        minHeight: 56,
        justifyContent: 'center',
        gap: 2,
        paddingHorizontal: 10,
        paddingVertical: 8,
        borderRadius: 14,
        borderWidth: 1,
        borderStyle: 'dashed',
        borderColor: colors.readerBorder,
        backgroundColor: colors.readerPaper,
    },
    slotFilled: {
        borderStyle: 'solid',
        borderColor: colors.inkSlate,
    },
    slotLabelRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
    },
    slotLabel: {
        fontSize: 12,
        fontWeight: '600',
        color: colors.readerMutedInk,
    },
    slotValue: {
        fontSize: 14,
        fontWeight: '600',
        color: colors.inkSlate,
    },
    slotEmpty: {
        fontWeight: '400',
        color: colors.readerMutedInk,
    },
    addButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        height: 50,
        borderRadius: 14,
        backgroundColor: colors.inkSlate,
    },
    addButtonDisabled: {
        opacity: 0.35,
    },
    addButtonText: {
        fontSize: 16,
        fontWeight: '600',
        color: colors.readerPaper,
    },
});

export default LyricWebSearch;
