import { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
    Animated,
    Keyboard,
    KeyboardAvoidingView,
    Linking,
    Pressable,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { MaterialIcons } from '@expo/vector-icons';
import { useTranslation } from '../../hooks/useTranslation';
import useDictation from '../../hooks/useDictation';
import usePresence from '../../hooks/usePresence';
import useReduceMotion from '../../hooks/useReduceMotion';
import useWindowOrigin from '../../hooks/useWindowOrigin';
import { getLocalizedLanguageName } from '../../i18n/userFacing';
import { voiceLocaleFor } from '../../services/listenPlayer';
import { withSpoken } from '../../services/spokenNote';
import { fontFamilies, useTheme } from '../../theme';
import { MOTION } from '../ui/motion';
import Glass from '../ui/Glass';
import HighlightDots from './HighlightDots';

// Which language notes are spoken in: 'own' (the app's) or 'book'.
const SPOKEN_LANGUAGE_KEY = 'noteSpokenLanguage';
const sameLanguage = (a, b) => voiceLocaleFor(a).split('-')[0] === voiceLocaleFor(b).split('-')[0];

const ERROR_TEXTS = {
    permission: 'note.micPermission',
    network: 'note.micNetwork',
    language: 'note.micLanguage',
    failed: 'note.micFailed',
};

/**
 * NoteEditor — writing (or saying) a note on a passage: a glass panel sitting
 * on the keyboard. `draft`: { quote, note, color }, or null when closed.
 * Leaving it any way saves it: `onDone({ note, color })`. `onTop(y)` tells
 * where its top edge is in the window, so the passage can be kept above it.
 * `finishRef` is filled with what closes it, for the back button.
 */
const NoteEditor = ({ draft, bottomInset = 0, interfaceLanguage, bookLanguage, onDone, onTop, finishRef = null }) => {
    const { t } = useTranslation();
    const { colors } = useTheme();
    const reduceMotion = useReduceMotion();
    const { ref, onLayout, frame } = useWindowOrigin();
    const visible = Boolean(draft);
    const { mounted, progress } = usePresence(visible, { duration: MOTION.standard, easing: MOTION.easing, reduceMotion });
    const shownRef = useRef(draft);
    if (draft) shownRef.current = draft;

    // With the keyboard down, it keeps clear of the phone's own buttons.
    const [keyboardUp, setKeyboardUp] = useState(false);
    useEffect(() => {
        const shown = Keyboard.addListener('keyboardDidShow', () => setKeyboardUp(true));
        const hidden = Keyboard.addListener('keyboardDidHide', () => setKeyboardUp(false));
        return () => {
            shown.remove();
            hidden.remove();
        };
    }, []);

    const [text, setText] = useState('');
    const [color, setColor] = useState(null);
    const textRef = useRef('');
    const write = useCallback((next) => {
        textRef.current = next;
        setText(next);
    }, []);

    // What was written before the microphone went on; what is said goes after it.
    const spokenAfterRef = useRef('');
    const dictation = useDictation((spoken) => write(withSpoken(spokenAfterRef.current, spoken)));
    const { listening, cancel } = dictation;
    const [spokenLanguage, setSpokenLanguage] = useState('own');
    const twoLanguages = !sameLanguage(interfaceLanguage, bookLanguage);
    const spokenCode = twoLanguages && spokenLanguage === 'book' ? bookLanguage : interfaceLanguage;

    useEffect(() => {
        AsyncStorage.getItem(SPOKEN_LANGUAGE_KEY)
            .then((stored) => { if (stored === 'book') setSpokenLanguage('book'); })
            .catch(() => {});
    }, []);
    useEffect(() => {
        if (!draft) return;
        write(draft.note || '');
        setColor(draft.color);
    }, [draft, write]);

    const listen = (code) => {
        spokenAfterRef.current = textRef.current;
        dictation.start(voiceLocaleFor(code));
    };
    const toggleListening = () => {
        if (listening) dictation.stop();
        else listen(spokenCode);
    };
    const switchLanguage = () => {
        const next = spokenLanguage === 'book' ? 'own' : 'book';
        setSpokenLanguage(next);
        AsyncStorage.setItem(SPOKEN_LANGUAGE_KEY, next).catch(() => {});
        // What was made of it in the wrong language goes.
        cancel();
        write(spokenAfterRef.current);
        listen(next === 'book' ? bookLanguage : interfaceLanguage);
    };

    const finish = () => {
        cancel();
        Keyboard.dismiss();
        onDone?.({ note: textRef.current.trim(), color });
    };
    useEffect(() => {
        if (!finishRef) return undefined;
        finishRef.current = finish;
        return () => {
            finishRef.current = null;
        };
    });

    const frameY = frame?.y ?? 0;
    const panelTopRef = useRef(null);
    const reportTop = useCallback((y) => {
        panelTopRef.current = y;
        onTop?.(frameY + y);
    }, [frameY, onTop]);
    useEffect(() => {
        if (panelTopRef.current != null) onTop?.(frameY + panelTopRef.current);
    }, [frameY, onTop]);

    if (!mounted) return null;

    const errorText = dictation.error ? t(ERROR_TEXTS[dictation.error] ?? ERROR_TEXTS.failed) : '';

    return (
        <View ref={ref} onLayout={onLayout} collapsable={false} pointerEvents={visible ? 'auto' : 'none'} style={styles.overlay}>
            <Pressable
                style={StyleSheet.absoluteFill}
                onPress={finish}
                accessibilityRole="button"
                accessibilityLabel={t('common.done')}
            />
            <KeyboardAvoidingView behavior="padding" style={styles.avoider} pointerEvents="box-none">
                <Animated.View
                    accessibilityViewIsModal
                    onLayout={(event) => reportTop(event.nativeEvent.layout.y)}
                    style={[
                        styles.place,
                        {
                            opacity: progress,
                            transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [40, 0] }) }],
                        },
                        { marginBottom: 8 + (keyboardUp ? 0 : bottomInset) },
                    ]}
                >
                    <Glass group="reader" tone="panel" radius={26} style={styles.glass}>
                        <Text style={[styles.quote, { color: colors.textTertiary }]} numberOfLines={1}>
                            {shownRef.current?.quote}
                        </Text>
                        <TextInput
                            value={text}
                            onChangeText={(next) => {
                                // Typing takes over from the voice.
                                if (listening) cancel();
                                write(next);
                            }}
                            placeholder={listening ? t('note.listening') : t('note.placeholder')}
                            placeholderTextColor={colors.textTertiary}
                            selectionColor={colors.text}
                            multiline
                            autoFocus
                            textAlignVertical="top"
                            style={[styles.input, { color: colors.text }]}
                            accessibilityLabel={t('note.placeholder')}
                            testID="note-input"
                        />
                        {errorText ? (
                            <Pressable
                                disabled={dictation.error !== 'permission'}
                                onPress={() => Linking.openSettings().catch(() => {})}
                                accessibilityRole={dictation.error === 'permission' ? 'button' : 'text'}
                            >
                                <Text style={[styles.error, { color: colors.textSecondary }]}>{errorText}</Text>
                            </Pressable>
                        ) : null}
                        <View style={styles.row}>
                            {listening ? null : <HighlightDots selected={color} onPick={setColor} width={40} />}
                            {dictation.available ? (
                                <MicButton
                                    colors={colors}
                                    listening={listening}
                                    level={dictation.level}
                                    onPress={toggleListening}
                                    label={listening ? t('note.stopListening') : t('note.speak')}
                                />
                            ) : null}
                            {listening && twoLanguages ? (
                                <Pressable
                                    onPress={switchLanguage}
                                    style={({ pressed }) => [
                                        styles.language,
                                        { borderColor: colors.glassEdge },
                                        pressed && styles.pressed,
                                    ]}
                                    accessibilityRole="button"
                                    accessibilityLabel={t('note.switchLanguage', {
                                        language: getLocalizedLanguageName(spokenLanguage === 'book' ? interfaceLanguage : bookLanguage, t),
                                    })}
                                    testID="note-language"
                                >
                                    <Text style={[styles.languageText, { color: colors.text }]} numberOfLines={1}>
                                        {getLocalizedLanguageName(spokenCode, t)}
                                    </Text>
                                    <MaterialIcons name="swap-horiz" size={17} color={colors.textTertiary} />
                                </Pressable>
                            ) : null}
                            <View style={styles.gap} />
                            <Pressable
                                onPress={finish}
                                style={({ pressed }) => [styles.done, { backgroundColor: colors.inkSlate }, pressed && styles.pressed]}
                                accessibilityRole="button"
                                testID="note-done"
                            >
                                <Text style={[styles.doneText, { color: colors.readerPaper }]}>{t('common.done')}</Text>
                            </Pressable>
                        </View>
                    </Glass>
                </Animated.View>
            </KeyboardAvoidingView>
        </View>
    );
};

// Filled while it listens, with a ring that swells with the voice.
const MicButton = ({ colors, listening, level, onPress, label }) => (
    <Pressable
        onPress={onPress}
        style={({ pressed }) => [styles.mic, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityState={{ selected: listening }}
        accessibilityLabel={label}
        testID="note-mic"
    >
        {listening ? (
            <>
                <Animated.View
                    style={[
                        styles.micRing,
                        {
                            backgroundColor: colors.inkSlate,
                            transform: [{ scale: level.interpolate({ inputRange: [0, 1], outputRange: [1, 1.4] }) }],
                        },
                    ]}
                />
                <View style={[styles.micFill, { backgroundColor: colors.inkSlate }]} />
            </>
        ) : null}
        <MaterialIcons name={listening ? 'mic' : 'mic-none'} size={23} color={listening ? colors.readerPaper : colors.text} />
    </Pressable>
);

const styles = StyleSheet.create({
    overlay: {
        ...StyleSheet.absoluteFillObject,
        zIndex: 52,
    },
    avoider: {
        flex: 1,
        justifyContent: 'flex-end',
    },
    place: {
        marginHorizontal: 8,
    },
    glass: {
        paddingTop: 14,
        paddingBottom: 6,
        paddingLeft: 18,
        paddingRight: 10,
    },
    quote: {
        marginRight: 8,
        fontFamily: fontFamilies.krSerifRegular,
        fontSize: 14,
        lineHeight: 20,
    },
    input: {
        minHeight: 76,
        maxHeight: 150,
        marginTop: 6,
        padding: 0,
        paddingRight: 8,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 17,
        lineHeight: 25,
    },
    error: {
        paddingVertical: 6,
        paddingRight: 8,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
    },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: 48,
        marginLeft: -8,
    },
    gap: {
        flex: 1,
    },
    mic: {
        width: 44,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
    },
    micFill: {
        position: 'absolute',
        width: 36,
        height: 36,
        borderRadius: 18,
    },
    micRing: {
        position: 'absolute',
        width: 36,
        height: 36,
        borderRadius: 18,
        opacity: 0.22,
    },
    language: {
        height: 36,
        marginLeft: 8,
        paddingLeft: 13,
        paddingRight: 9,
        borderRadius: 18,
        borderWidth: 1,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        flexShrink: 1,
    },
    languageText: {
        flexShrink: 1,
        fontFamily: fontFamilies.sansMedium,
        fontSize: 14,
        lineHeight: 19,
    },
    pressed: {
        opacity: 0.6,
    },
    done: {
        height: 40,
        paddingHorizontal: 20,
        borderRadius: 20,
        alignItems: 'center',
        justifyContent: 'center',
    },
    doneText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 15,
        lineHeight: 20,
    },
});

export default memo(NoteEditor);
