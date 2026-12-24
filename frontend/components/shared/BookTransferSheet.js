import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import {
    formatTransferDate,
    useBookTransferContext,
    useBookTransferState,
} from '../../hooks/useBookTransfer';
import { useTranslation } from '../../hooks/useTranslation';
import {
    booksToGet,
    booksToSend,
    deleteTransferredCopies,
    getBooks,
    refreshBookTransfer,
    sendBooks,
    stopBookTransfer,
} from '../../services/bookTransfer';
import { showDialog } from '../../services/dialog';
import { formatNumber } from '../../services/interfaceLanguage';
import { fontFamilies, useTheme } from '../../theme';
import ProgressBar from '../ui/ProgressBar';
import LoadingDots from './LoadingDots';
import { SheetFrame } from './WordCheckModal';

const Option = ({ icon, title, note, onPress, primary = false, colors, styles }) => (
    <TouchableOpacity
        onPress={onPress}
        style={[styles.option, primary && styles.optionPrimary]}
        accessibilityRole="button"
    >
        <View style={[styles.optionIcon, primary && styles.optionIconPrimary]}>
            <Feather name={icon} size={18} color={primary ? colors.white : colors.text} />
        </View>
        <View style={styles.optionText}>
            <Text style={[styles.optionTitle, primary && styles.onPrimary]}>{title}</Text>
            <Text style={[styles.optionNote, primary && styles.onPrimary]}>{note}</Text>
        </View>
        <Feather name="chevron-right" size={18} color={primary ? colors.white : colors.textTertiary} />
    </TouchableOpacity>
);

/**
 * BookTransferSheet — Profile's "Move books to a new device", the same sheet
 * on both devices: the old one sends its book files to the account, the new
 * one downloads them. The run goes on when the sheet closes
 * (services/bookTransfer.js); opening it again shows how far it is.
 */
const BookTransferSheet = ({ visible, onClose, user, books, shelf }) => {
    const { colors } = useTheme();
    const { t } = useTranslation();
    const styles = useMemo(() => createStyles(colors), [colors]);
    const context = useBookTransferContext({ user, shelf });
    const transfer = useBookTransferState();
    const [checking, setChecking] = useState(false);

    const check = async () => {
        if (!context) return;
        setChecking(true);
        await refreshBookTransfer(context, { pull: true });
        setChecking(false);
    };
    useEffect(() => {
        if (visible) check();
        // Once each time it opens, or when the account is ready.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [visible, Boolean(context)]);

    const { running, status, sentHere, marksHere, result, error } = transfer;
    const toGet = booksToGet(books, status);
    const toSend = booksToSend(books, status);
    const sentCount = (status?.active && sentHere ? books ?? [] : [])
        .filter((book) => book.downloaded !== false && status.stored.has(book.cloudId)).length;
    // Someone who only reads library books has just bookmarks and notes to move.
    const marksOnly = !toGet.length && !toSend.length && !sentCount;
    const marksReady = Boolean(marksOnly && sentHere && status?.marksAt);
    const marksToSend = marksOnly && marksHere && !status?.marksAt;

    const askToDelete = () => showDialog({
        title: t('transfer.deleteTitle'),
        body: t('transfer.deleteBody'),
        cancelLabel: t('common.cancel'),
        confirmLabel: t('transfer.delete'),
        destructive: true,
        onConfirm: () => deleteTransferredCopies(context),
    });

    const renderRunning = () => (
        <View style={styles.block}>
            <Text style={styles.heading} accessibilityLiveRegion="polite">
                {transfer.total > 0
                    ? t(running === 'sending' ? 'transfer.sending' : 'transfer.getting', {
                        current: formatNumber(transfer.current),
                        total: formatNumber(transfer.total),
                    })
                    : t('transfer.preparing')}
            </Text>
            <Text style={styles.body} numberOfLines={1}>{transfer.title || ' '}</Text>
            <ProgressBar progress={transfer.progress} height={6} style={styles.progress} />
            <Text style={styles.note}>{t('transfer.keepOpen')}</Text>
            <TouchableOpacity onPress={stopBookTransfer} style={styles.textButton} accessibilityRole="button">
                <Text style={styles.textButtonLabel}>{t('transfer.stop')}</Text>
            </TouchableOpacity>
        </View>
    );

    const renderIdle = () => (
        <>
            <Text style={styles.intro}>{t('transfer.intro')}</Text>
            {error ? (
                <Text style={[styles.intro, styles.problem]} accessibilityLiveRegion="polite">
                    {t(error === 'full' ? 'transfer.full' : 'transfer.error')}
                </Text>
            ) : null}
            {result?.failed ? (
                <Text style={[styles.intro, styles.problem]} accessibilityLiveRegion="polite">
                    {t('transfer.failed', { count: formatNumber(result.failed) })}
                </Text>
            ) : null}
            {result?.marksFailed ? (
                <Text style={[styles.intro, styles.problem]}>{t('transfer.marksFailed')}</Text>
            ) : null}
            {result?.leftOut?.length ? (
                <Text style={styles.intro}>
                    {t('transfer.leftOut', { titles: result.leftOut.map((title) => title || t('common.untitled')).join(', ') })}
                </Text>
            ) : null}
            {result?.kind === 'getting' && result.moved > 0 && !toGet.length ? (
                <Text style={[styles.intro, styles.strong]} accessibilityLiveRegion="polite">{t('transfer.received')}</Text>
            ) : null}

            {!context ? (
                <Text style={[styles.intro, styles.problem]}>{t('transfer.error')}</Text>
            ) : null}
            {checking && !status ? (
                <View style={styles.checking}><LoadingDots color={colors.textTertiary} /></View>
            ) : null}
            {context && !checking && error && !status ? (
                <TouchableOpacity onPress={check} style={styles.textButton} accessibilityRole="button">
                    <Text style={styles.textButtonLabel}>{t('common.tryAgain')}</Text>
                </TouchableOpacity>
            ) : null}

            {context && status ? (
                <>
                    {sentCount > 0 ? (
                        <View style={[styles.block, styles.ready]}>
                            <Text style={styles.heading}>
                                {t('transfer.readyTitle', { count: formatNumber(sentCount) })}
                            </Text>
                            <Text style={styles.body}>
                                {t('transfer.readyBody', { date: formatTransferDate(status.expiresAt) })}
                            </Text>
                            {user?.email ? <Text style={styles.account} numberOfLines={1}>{user.email}</Text> : null}
                        </View>
                    ) : null}
                    {toGet.length ? (
                        <Option
                            primary
                            icon="download"
                            title={t('transfer.get')}
                            note={t('transfer.getNote', { count: formatNumber(toGet.length) })}
                            onPress={() => getBooks(context)}
                            colors={colors}
                            styles={styles}
                        />
                    ) : null}
                    {toSend.length ? (
                        <Option
                            primary={!toGet.length && !sentCount}
                            icon="upload"
                            title={t('transfer.send')}
                            note={t('transfer.sendNote', { count: formatNumber(toSend.length) })}
                            onPress={() => sendBooks(context)}
                            colors={colors}
                            styles={styles}
                        />
                    ) : null}
                    {marksReady ? (
                        <View style={[styles.block, styles.ready]}>
                            <Text style={styles.heading}>{t('transfer.marksReady')}</Text>
                            <Text style={styles.body}>
                                {t('transfer.marksReadyBody', { date: formatTransferDate(status.expiresAt) })}
                            </Text>
                            {user?.email ? <Text style={styles.account} numberOfLines={1}>{user.email}</Text> : null}
                        </View>
                    ) : null}
                    {marksToSend ? (
                        <Option
                            primary
                            icon="upload"
                            title={t('transfer.sendMarks')}
                            note={t('transfer.sendMarksNote')}
                            onPress={() => sendBooks(context)}
                            colors={colors}
                            styles={styles}
                        />
                    ) : null}
                    {!toGet.length && !toSend.length && !status.stored.size && !marksReady && !marksToSend ? (
                        <Text style={styles.intro}>{t('transfer.nothing')}</Text>
                    ) : null}
                    {status.stored.size || (sentHere && status.marksAt) ? (
                        <TouchableOpacity onPress={askToDelete} style={styles.textButton} accessibilityRole="button">
                            <Text style={styles.textButtonLabel}>{t('transfer.delete')}</Text>
                        </TouchableOpacity>
                    ) : null}
                </>
            ) : null}
        </>
    );

    return (
        <SheetFrame visible={visible} onClose={onClose} title={t('transfer.title')}>
            <ScrollView bounces={false} style={styles.scroller}>
                {running ? renderRunning() : renderIdle()}
            </ScrollView>
        </SheetFrame>
    );
};

const createStyles = (colors) => StyleSheet.create({
    scroller: {
        flexGrow: 0,
    },
    intro: {
        marginHorizontal: 20,
        marginBottom: 14,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 14,
        lineHeight: 20,
        color: colors.textSecondary,
    },
    problem: {
        color: colors.danger,
    },
    strong: {
        fontFamily: fontFamilies.sansSemiBold,
        color: colors.text,
    },
    block: {
        marginHorizontal: 20,
        marginBottom: 10,
    },
    ready: {
        marginHorizontal: 16,
        padding: 14,
        borderRadius: 16,
        backgroundColor: colors.surfaceMuted,
    },
    heading: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 15,
        lineHeight: 20,
        color: colors.text,
    },
    body: {
        marginTop: 4,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 14,
        lineHeight: 20,
        color: colors.textSecondary,
    },
    account: {
        marginTop: 6,
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 14,
        lineHeight: 20,
        color: colors.text,
    },
    progress: {
        marginTop: 12,
        marginBottom: 12,
    },
    note: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: colors.textSecondary,
    },
    checking: {
        minHeight: 60,
        alignItems: 'center',
        justifyContent: 'center',
    },
    option: {
        marginHorizontal: 16,
        marginBottom: 10,
        paddingVertical: 14,
        paddingHorizontal: 14,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },
    optionPrimary: {
        backgroundColor: colors.inkSlate,
        borderColor: colors.inkSlate,
    },
    optionIcon: {
        width: 36,
        height: 36,
        borderRadius: 18,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.surfaceMuted,
    },
    optionIconPrimary: {
        backgroundColor: 'rgba(255, 255, 255, 0.18)',
    },
    optionText: {
        flex: 1,
        minWidth: 0,
    },
    optionTitle: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 15,
        lineHeight: 20,
        color: colors.text,
    },
    optionNote: {
        marginTop: 2,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: colors.textSecondary,
    },
    onPrimary: {
        color: colors.white,
    },
    textButton: {
        minHeight: 44,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 20,
    },
    textButtonLabel: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 14,
        lineHeight: 20,
        color: colors.textSecondary,
    },
});

export default BookTransferSheet;
