import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
    Linking,
    Platform,
    Pressable,
    ScrollView,
    StatusBar,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import { AuthModal } from './Auth';
import { deleteCurrentUserProfile } from '../services/accountDeletion';
import { Screen } from '../components/ui';
import Appear from '../components/ui/Appear';
import CardModal from '../components/ui/CardModal';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import FullScreenModal from '../components/ui/FullScreenModal';
import { showDialog } from '../services/dialog';
import { showMessage } from '../services/messageBar';
import { VIDEO, getMusicApp, subscribeMusicApp } from '../services/musicApp';
import { getNowPlaying, openNowPlayingAccess, subscribeNowPlaying } from '../services/nowPlaying';
import WordCheckModal, { OptionSheet } from '../components/shared/WordCheckModal';
import LevelAdjustSheet from '../components/shared/LevelAdjustSheet';
import { hasVocabSizeGrid } from '../services/vocabSizeLevels';
import { hasWordCheck } from '../services/wordCheck';
import { daysUntilWordCheck } from '../services/wordCheckSchedule';
import { useAppContext } from '../contexts/AppContext';
import { useLocalOwner } from '../contexts/LocalOwnerContext';
import { useTranslation } from '../hooks/useTranslation';
import { useNavigationButtonsInset } from '../hooks/useNavigationButtonsInset';
import { getUserFacingErrorMessage } from '../i18n/userFacing';
import { formatNumber } from '../services/interfaceLanguage';
import {
    getActiveTargetLanguageOptionId,
    getInterfaceLanguageLabel,
    KRDICT_INTERFACE_LANGUAGE_OPTIONS,
    TARGET_LANGUAGE_OPTIONS,
} from '../constants/languages';
import {
    CONTACT_EMAIL,
    PRIVACY_POLICY_URL,
    TERMS_OF_SERVICE_URL,
} from '../constants/links';
import { fontFamilies, radii, spacing, textStyles, useTheme } from '../theme';
import ReaderGuide from '../components/Guide/ReaderGuide';
import LevelCard from '../components/shared/LevelCard';
import BookTransferSheet from '../components/shared/BookTransferSheet';
import FriendsSection from '../components/Friends/FriendsSection';
import WordStatsCard from '../components/shared/WordStatsCard';
import FinishedReads from '../components/shared/FinishedReads';
import PageHeader from '../components/ui/PageHeader';
import PageStack from '../components/ui/PageStack';
import FinishedShelf from '../components/Profile/FinishedShelf';
import SettingsPage from '../components/Profile/SettingsPage';
import { finishedReads } from '../services/finishedReads';
import MusicAppSheet from '../components/Songs/MusicAppSheet';
import NowPlayingAccessSheet from '../components/Songs/NowPlayingAccessSheet';
import { useReadingRecapSetting } from '../hooks/useReadingRecap';
import { useSavedWordsNotificationSetting } from '../hooks/useSavedWordsNotification';

const getProfileColors = (themeColors) => ({
    bg: themeColors.bgPage,
    surface: themeColors.surface,
    muted: themeColors.surfaceMuted,
    surfaceMuted: themeColors.surfaceMuted,
    ink: themeColors.text,
    inkSlate: themeColors.inkSlate,
    body: themeColors.textMuted,
    secondary: themeColors.textSecondary,
    sub: themeColors.textTertiary,
    faint: themeColors.textSubtle,
    border: themeColors.divider,
    hardBorder: themeColors.border,
    strongBorder: themeColors.borderStrong,
    accent: themeColors.accent,
    danger: themeColors.danger,
    white: themeColors.white,
    cream: themeColors.glyphCream,
});

// The reader-facing label of a vocabulary tier ("About 3,000 words", "HSK 3").
export const vocabEstimateLabel = (tier, t) => {
    if (!tier) return null;
    if (tier.advanced) return t('vocabLevel.advancedTier');
    if (tier.label) return tier.label;
    return t('profile.vocabEstimateWords', { count: formatNumber(tier.threshold) });
};

const PAGE_BOTTOM_PADDING = 32;

const Profile = ({ user, books, currentBook, bookTransferShelf, signOut, updateUsername, navigation, route }) => {
    const [isSigningOut, setIsSigningOut] = useState(false);
    const [showSignOutModal, setShowSignOutModal] = useState(false);
    const [showDeleteModal, setShowDeleteModal] = useState(false);
    const [isDeletingAccount, setIsDeletingAccount] = useState(false);
    const [showAuthModal, setShowAuthModal] = useState(false);
    const [authMode, setAuthMode] = useState('signin');
    const [showNameEditor, setShowNameEditor] = useState(false);
    const [showInterfaceLanguagePicker, setShowInterfaceLanguagePicker] = useState(false);
    const [showContactModal, setShowContactModal] = useState(false);
    const [emailCopied, setEmailCopied] = useState(false);
    const [draftName, setDraftName] = useState('');
    const [isSavingName, setIsSavingName] = useState(false);
    const nameInputRef = useRef(null);
    const [showTargetLanguagePicker, setShowTargetLanguagePicker] = useState(false);
    const [showWordCheck, setShowWordCheck] = useState(false);
    const [showReaderGuide, setShowReaderGuide] = useState(false);
    const [showFinishedReads, setShowFinishedReads] = useState(false);
    // A read opening from that page covers it at once: no slide back first.
    const leavingFinishedRef = useRef(false);
    const [showPlayingAccess, setShowPlayingAccess] = useState(false);
    const [showMusicApp, setShowMusicApp] = useState(false);
    const musicApp = useSyncExternalStore(subscribeMusicApp, getMusicApp, getMusicApp);
    const nowPlaying = useSyncExternalStore(subscribeNowPlaying, getNowPlaying, getNowPlaying);
    const openReaderGuide = () => {
        // An Android window takes on the status bar's colours as it opens, and
        // the guide's own StatusBar can come too late: dark on its dark page.
        if (Platform.OS === 'android') StatusBar.setBarStyle('light-content');
        setShowReaderGuide(true);
    };
    // Notifications and personalized vocabulary keep their stored settings
    // (AppContext) but no longer have rows here.
    const {
        interfaceLanguage,
        setInterfaceLanguage,
        targetLanguage,
        setTargetLanguage,
        setChineseScript,
        themeMode,
        setThemeMode,
        activeProfileId,
    } = useAppContext();
    const { activeOwnerId } = useLocalOwner();
    const theme = useTheme();
    const profileColors = useMemo(() => getProfileColors(theme.colors), [theme.colors]);
    const styles = useMemo(() => createStyles(profileColors, theme.colors), [profileColors, theme.colors]);
    const navigationButtonsInset = useNavigationButtonsInset();
    const { t, language } = useTranslation();
    const isAnonymous = Boolean(user?.is_anonymous);
    const isGuest = !user?.id || isAnonymous;
    const showVocabRow = hasVocabSizeGrid(targetLanguage);

    const displayName = useMemo(() => {
        const metadataName = user?.user_metadata?.username
            || user?.user_metadata?.display_name
            || user?.user_metadata?.name;

        if (metadataName && String(metadataName).trim()) {
            return String(metadataName).trim();
        }

        return null;
    }, [user?.user_metadata]);
    const shownName = displayName ?? t('profile.defaultName');

    const interfaceLanguageOptions = KRDICT_INTERFACE_LANGUAGE_OPTIONS;

    useEffect(() => {
        if (user?.id) {
            setShowAuthModal(false);
        }
    }, [user?.id]);

    // The level isn't set here (that would wipe what reading has taught the
    // model): underlines that feel off get the reader's underline slider, or
    // the word check, which adds evidence (once a week).
    const [showLevelAdjust, setShowLevelAdjust] = useState(false);
    const [checkDaysLeft, setCheckDaysLeft] = useState(0);
    // What the estimate rests on, as LevelCard says it.
    const [levelBasis, setLevelBasis] = useState([]);
    const openLevelAdjust = useCallback(async (basis = []) => {
        setLevelBasis(basis);
        setCheckDaysLeft(await daysUntilWordCheck(activeOwnerId, activeProfileId, targetLanguage));
        setShowLevelAdjust(true);
    }, [activeOwnerId, activeProfileId, targetLanguage]);

    // One thing to know, with one button to put it away.
    const showNotice = (title, body) => showDialog({ title, body, confirmLabel: t('common.close') });

    const goBack = () => {
        if (navigation?.canGoBack?.()) {
            navigation.goBack();
            return;
        }
        navigation?.navigate?.('Home');
    };

    const performSignOut = async () => {
        if (isSigningOut) {
            return;
        }

        setIsSigningOut(true);
        try {
            await signOut?.();
        } catch (error) {
            showNotice(t('profile.signOutFailed'), getUserFacingErrorMessage(error, t, 'common.genericError', language));
        } finally {
            setIsSigningOut(false);
            setShowSignOutModal(false);
        }
    };

    const performDeleteAccount = async () => {
        if (isDeletingAccount) {
            return;
        }

        setIsDeletingAccount(true);
        let profileDeleted = false;
        try {
            await deleteCurrentUserProfile();
            profileDeleted = true;
            setShowDeleteModal(false);
            await signOut?.();
        } catch (error) {
            if (profileDeleted) {
                // The account is gone; only the follow-up sign-out failed.
                // Don't tell the user the deletion failed.
                console.warn('[Profile] Sign-out after account deletion failed:', error?.message ?? error);
                showNotice(t('profile.signOutFailed'), t('profile.signOutAfterDeleteFailed'));
            } else {
                // The question goes first, or it would cover the notice.
                setShowDeleteModal(false);
                showNotice(t('profile.deleteAccountFailed'), getUserFacingErrorMessage(error, t, 'common.genericError', language));
            }
        } finally {
            setIsDeletingAccount(false);
        }
    };

    const handleInterfaceLanguageSelect = (language) => {
        if (language === targetLanguage) {
            return;
        }

        setInterfaceLanguage(language);
        setShowInterfaceLanguagePicker(false);
    };

    const activeTargetOptionId = getActiveTargetLanguageOptionId(targetLanguage);
    const activeTargetOption = TARGET_LANGUAGE_OPTIONS.find((option) => option.id === activeTargetOptionId);

    const handleTargetLanguageSelect = (option) => {
        setShowTargetLanguagePicker(false);
        if (option.id === activeTargetOptionId) {
            return;
        }
        // Chinese is a single option now; a per-script choice can still ride along
        // (option.chineseScript) but the picker no longer sets one — the panel shows
        // both Simplified and Traditional regardless.
        if (option.chineseScript) {
            setChineseScript(option.chineseScript);
        }
        setTargetLanguage(option.targetLanguage);
    };

    const openAuthModal = (mode) => {
        setAuthMode(mode);
        setShowAuthModal(true);
    };

    const wordNotification = useSavedWordsNotificationSetting();
    const recapNotification = useReadingRecapSetting();

    const [showBookTransfer, setShowBookTransfer] = useState(false);
    const openBookTransfer = () => {
        if (!isGuest) {
            setShowBookTransfer(true);
            return;
        }
        // Books move through an account, which a guest doesn't have yet.
        showDialog({
            title: t('transfer.title'),
            body: t('transfer.guestBody'),
            cancelLabel: t('common.cancel'),
            confirmLabel: t('auth.createAccount'),
            onConfirm: () => openAuthModal('signup'),
        });
    };
    // The download was accepted as the app opened: show how far it is.
    const showBookTransferAt = route?.params?.showBookTransfer;
    useEffect(() => {
        if (showBookTransferAt) setShowBookTransfer(true);
    }, [showBookTransferAt]);

    const openNameEditor = () => {
        setDraftName(displayName ?? '');
        setShowNameEditor(true);
    };

    const openLink = (url) => {
        Linking.openURL(url).catch(() => {
            showMessage({ text: t('profile.linkUnavailable') });
        });
    };

    const openContactModal = () => {
        setEmailCopied(false);
        setShowContactModal(true);
    };

    const handleCopyEmail = async () => {
        try {
            await Clipboard.setStringAsync(CONTACT_EMAIL);
            setEmailCopied(true);
        } catch (error) {
            showMessage({ text: t('profile.linkUnavailable') });
        }
    };

    const handleSaveName = async () => {
        const nextName = draftName.trim();
        if (!nextName) {
            showNotice(t('profile.usernameRequiredTitle'), t('profile.usernameRequiredBody'));
            return;
        }

        if (!updateUsername) {
            showNotice(t('profile.usernameUnavailableTitle'), t('profile.usernameUnavailableBody'));
            return;
        }

        setIsSavingName(true);
        try {
            await updateUsername(nextName);
            setShowNameEditor(false);
        } catch (error) {
            showNotice(t('profile.saveFailed'), getUserFacingErrorMessage(error, t, 'common.genericError', language));
        } finally {
            setIsSavingName(false);
        }
    };

    const finished = useMemo(() => finishedReads(books, targetLanguage), [books, targetLanguage]);
    const openFinishedReads = () => {
        leavingFinishedRef.current = false;
        setShowFinishedReads(true);
    };
    const closeFinishedReads = useCallback(() => setShowFinishedReads(false), []);
    // Home opens it, as it does everything else on the shelf: it may have to be
    // downloaded again first.
    const openFinishedRead = (item) => {
        leavingFinishedRef.current = true;
        setShowFinishedReads(false);
        navigation?.navigate?.('Home', { openBook: { uri: item.uri, at: Date.now() } });
    };
    const [showSettings, setShowSettings] = useState(false);
    const closeSettings = useCallback(() => setShowSettings(false), []);
    const openSettings = () => {
        leavingFinishedRef.current = false;
        setShowSettings(true);
    };
    const bottomPadding = PAGE_BOTTOM_PADDING + navigationButtonsInset;

    const settingsPage = showSettings ? (
        <Screen backgroundColor={profileColors.bg} contentContainerStyle={styles.screenContent}>
            <SettingsPage
                styles={styles}
                profileColors={profileColors}
                bottomPadding={bottomPadding}
                onClose={closeSettings}
                languages={{
                    target: activeTargetOption?.label,
                    onTarget: () => setShowTargetLanguagePicker(true),
                    interface: getInterfaceLanguageLabel(interfaceLanguage),
                    onInterface: () => setShowInterfaceLanguagePicker(true),
                }}
                themeMode={themeMode}
                onThemeMode={setThemeMode}
                notification={wordNotification.available ? wordNotification : null}
                recap={recapNotification.available ? recapNotification : null}
                onGuide={openReaderGuide}
                songs={nowPlaying.supported ? {
                    following: nowPlaying.access,
                    // Off is Android's switch too, on the same screen.
                    onFollowing: () => (nowPlaying.access ? openNowPlayingAccess() : setShowPlayingAccess(true)),
                    app: musicApp === VIDEO ? t('song.musicApp.video') : musicApp?.appName,
                    onApp: nowPlaying.access ? () => setShowMusicApp(true) : null,
                } : null}
                account={{
                    isGuest,
                    onSignIn: () => openAuthModal('signin'),
                    name: shownName,
                    onName: openNameEditor,
                    email: user?.email,
                    signingOut: isSigningOut,
                    onSignOut: () => setShowSignOutModal(true),
                    deleting: isDeletingAccount,
                    onDelete: () => setShowDeleteModal(true),
                }}
                onMoveBooks={openBookTransfer}
                links={{
                    onPrivacy: () => openLink(PRIVACY_POLICY_URL),
                    onTerms: () => openLink(TERMS_OF_SERVICE_URL),
                    onContact: openContactModal,
                }}
            />
        </Screen>
    ) : null;
    const finishedPage = showFinishedReads ? (
        <Screen backgroundColor={profileColors.bg} contentContainerStyle={styles.screenContent}>
            <FinishedReads items={finished} onOpen={openFinishedRead} onClose={closeFinishedReads} />
        </Screen>
    ) : null;

    return (
        <View style={styles.page}>
            <PageStack page={settingsPage ?? finishedPage} leaveAtOnce={leavingFinishedRef.current} backgroundColor={profileColors.bg}>
                <Screen backgroundColor={profileColors.bg} contentContainerStyle={styles.screenContent}>
                    <PageHeader title={shownName} onBack={goBack}>
                        <TouchableOpacity
                            onPress={openSettings}
                            style={styles.headerButton}
                            accessibilityRole="button"
                            accessibilityLabel={t('profile.settings')}
                        >
                            <Feather name="settings" size={21} color={profileColors.ink} />
                        </TouchableOpacity>
                    </PageHeader>
                    <ScrollView
                        style={styles.pageScroller}
                        // The page runs under the navigation bar; with buttons
                        // there, its end scrolls above them.
                        contentContainerStyle={[styles.pageScrollerContent, { paddingBottom: bottomPadding }]}
                        showsVerticalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                    >
                        {showVocabRow ? (
                            <LevelCard
                                ownerId={activeOwnerId}
                                profileId={activeProfileId}
                                language={targetLanguage}
                                userId={isGuest ? null : user?.id}
                                onAdjust={openLevelAdjust}
                            />
                        ) : null}
                        <WordStatsCard
                            ownerId={activeOwnerId}
                            profileId={activeProfileId}
                            language={targetLanguage}
                            navigation={navigation}
                        />
                        <View style={styles.rowDivider} />
                        <FinishedShelf items={finished} onPress={openFinishedReads} />
                        <View style={styles.rowDivider} />
                        <FriendsSection
                            user={user}
                            isGuest={isGuest}
                            ownerId={activeOwnerId}
                            books={books}
                            currentBook={currentBook}
                            navigation={navigation}
                            onSignIn={() => openAuthModal('signin')}
                            styles={styles}
                            profileColors={profileColors}
                        />
                        {isGuest ? (
                            <>
                                <View style={styles.rowDivider} />
                                <View style={styles.guest}>
                                    <Text style={styles.guestText}>{t('profile.savedHere')}</Text>
                                    <TouchableOpacity
                                        activeOpacity={0.86}
                                        onPress={() => openAuthModal('signin')}
                                        style={styles.guestButton}
                                        accessibilityRole="button"
                                    >
                                        <Text style={styles.guestButtonText} numberOfLines={1}>{t('profile.signIn')}</Text>
                                    </TouchableOpacity>
                                </View>
                            </>
                        ) : null}
                    </ScrollView>
                </Screen>
            </PageStack>

            <WordCheckModal visible={showWordCheck} onClose={() => setShowWordCheck(false)} />

            {/* The reading guide from onboarding, played again full screen. */}
            <FullScreenModal visible={showReaderGuide} onClose={() => setShowReaderGuide(false)}>
                <SafeAreaProvider>
                    <ReaderGuide onClose={() => setShowReaderGuide(false)} finishLabel={t('common.done')} />
                </SafeAreaProvider>
            </FullScreenModal>

            {nowPlaying.supported ? (
                <>
                    <NowPlayingAccessSheet visible={showPlayingAccess} onClose={() => setShowPlayingAccess(false)} />
                    <MusicAppSheet visible={showMusicApp} onClose={() => setShowMusicApp(false)} />
                </>
            ) : null}

            <BookTransferSheet
                visible={showBookTransfer}
                onClose={() => setShowBookTransfer(false)}
                user={user}
                books={books}
                shelf={bookTransferShelf}
            />

            <LevelAdjustSheet
                visible={showLevelAdjust}
                onClose={() => setShowLevelAdjust(false)}
                basis={levelBasis}
                checkDaysLeft={checkDaysLeft}
                onUnderlines={() => {
                    setShowLevelAdjust(false);
                    navigation?.navigate?.('Read', { openSettings: 'words' });
                }}
                onCheck={hasWordCheck(targetLanguage)
                    ? () => {
                        setShowLevelAdjust(false);
                        setShowWordCheck(true);
                    }
                    : undefined}
            />

            <OptionSheet
                visible={showTargetLanguagePicker}
                onClose={() => setShowTargetLanguagePicker(false)}
                title={t('profile.learningLanguage')}
                note={t('profile.learningLanguageDesc')}
                rowHeight={54}
                options={TARGET_LANGUAGE_OPTIONS.map((option) => ({
                    key: option.id,
                    label: option.label,
                    fontFamily: fontFamilies.krSerifSemiBold,
                }))}
                selectedKey={activeTargetOptionId}
                onSelect={(key) => {
                    const option = TARGET_LANGUAGE_OPTIONS.find((item) => item.id === key);
                    if (option) handleTargetLanguageSelect(option);
                }}
            />

            <OptionSheet
                visible={showInterfaceLanguagePicker}
                onClose={() => setShowInterfaceLanguagePicker(false)}
                title={t('profile.interfaceLanguage')}
                note={t('profile.interfaceLanguageDesc')}
                footnote={t('profile.translationDisclaimer')}
                rowHeight={44}
                options={interfaceLanguageOptions.map((option) => ({
                    key: option.code,
                    label: option.label,
                    disabled: option.code === targetLanguage,
                }))}
                selectedKey={interfaceLanguage}
                onSelect={handleInterfaceLanguageSelect}
            />

            <CardModal
                visible={showContactModal}
                onClose={() => setShowContactModal(false)}
                colors={theme.colors}
                closeLabel={t('common.close')}
            >
                <Text style={styles.modalTitle}>{t('profile.contact')}</Text>
                <Text style={styles.modalHelper}>{t('profile.contactBody')}</Text>
                <Pressable onPress={handleCopyEmail} style={styles.contactEmailField}>
                    <Text style={styles.contactEmailText} selectable>{CONTACT_EMAIL}</Text>
                    <Appear key={emailCopied ? 'copied' : 'copy'} still={!emailCopied}>
                        <Feather
                            name={emailCopied ? 'check' : 'copy'}
                            size={18}
                            color={emailCopied ? profileColors.accent : profileColors.sub}
                        />
                    </Appear>
                </Pressable>
                <View style={styles.modalActions}>
                    <Pressable
                        onPress={() => setShowContactModal(false)}
                        style={styles.modalButton}
                    >
                        <Text style={styles.modalButtonText}>{t('common.close')}</Text>
                    </Pressable>
                    <Pressable
                        onPress={handleCopyEmail}
                        style={[styles.modalButton, styles.modalPrimaryButton]}
                    >
                        <Text style={[styles.modalButtonText, styles.modalPrimaryButtonText]}>
                            {emailCopied ? t('profile.emailCopied') : t('profile.copyEmail')}
                        </Text>
                    </Pressable>
                </View>
            </CardModal>

            <AuthModal
                visible={showAuthModal}
                mode={authMode}
                onClose={() => setShowAuthModal(false)}
                onAuthenticated={() => setShowAuthModal(false)}
            />

            <CardModal
                visible={showNameEditor}
                onClose={() => setShowNameEditor(false)}
                onShown={() => nameInputRef.current?.focus()}
                dismissable={!isSavingName}
                colors={theme.colors}
                closeLabel={t('common.cancel')}
            >
                <Text style={styles.modalTitle}>{t('profile.editUsernameTitle')}</Text>
                <TextInput
                    ref={nameInputRef}
                    value={draftName}
                    onChangeText={setDraftName}
                    autoCapitalize="none"
                    autoCorrect={false}
                    editable={!isSavingName}
                    placeholder={t('profile.usernamePlaceholder')}
                    placeholderTextColor={profileColors.faint}
                    style={styles.usernameInput}
                    returnKeyType="done"
                    onSubmitEditing={handleSaveName}
                />
                <View style={styles.modalActions}>
                    <Pressable
                        onPress={() => setShowNameEditor(false)}
                        style={styles.modalButton}
                        disabled={isSavingName}
                    >
                        <Text style={styles.modalButtonText}>{t('common.cancel')}</Text>
                    </Pressable>
                    <Pressable
                        onPress={handleSaveName}
                        style={[
                            styles.modalButton,
                            styles.modalPrimaryButton,
                            isSavingName && styles.buttonDisabled,
                        ]}
                        disabled={isSavingName}
                    >
                        <Text style={[styles.modalButtonText, styles.modalPrimaryButtonText]}>
                            {isSavingName ? t('common.working') : t('common.save')}
                        </Text>
                    </Pressable>
                </View>
            </CardModal>

            <ConfirmDialog
                visible={showSignOutModal}
                colors={theme.colors}
                title={t('profile.logoutTitle')}
                body={t('profile.logoutBody')}
                cancelLabel={t('common.cancel')}
                confirmLabel={t('profile.logout')}
                busy={isSigningOut}
                busyLabel={t('profile.loggingOut')}
                onCancel={() => setShowSignOutModal(false)}
                onConfirm={performSignOut}
            />

            <ConfirmDialog
                visible={showDeleteModal}
                colors={theme.colors}
                title={t('profile.deleteAccountTitle')}
                body={t('profile.deleteAccountBody')}
                cancelLabel={t('common.cancel')}
                confirmLabel={t('profile.deleteAccountConfirm')}
                destructive
                busy={isDeletingAccount}
                busyLabel={t('profile.deletingAccount')}
                onCancel={() => setShowDeleteModal(false)}
                onConfirm={performDeleteAccount}
            />
        </View>
    );
};

const createStyles = (profileColors, themeColors) => StyleSheet.create({
    screenContent: {
        flex: 1,
        paddingHorizontal: 0,
        paddingTop: 0,
        paddingBottom: 0,
        backgroundColor: profileColors.bg,
    },
    pageScroller: {
        flex: 1,
        width: '100%',
    },
    pageScrollerContent: {
        flexGrow: 1,
    },
    page: {
        flex: 1,
        backgroundColor: profileColors.bg,
    },
    headerButton: {
        width: 44,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
    },
    sectionLabel: {
        marginTop: 26,
        marginBottom: 2,
        marginHorizontal: 24,
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 13,
        lineHeight: 18,
        color: profileColors.sub,
    },
    // Right under the page's header.
    sectionLabelFirst: {
        marginTop: 8,
    },
    // A part of the page with a name of its own (Friends).
    sectionTitle: {
        marginTop: 18,
        marginHorizontal: 24,
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 16,
        lineHeight: 22,
        color: profileColors.ink,
    },
    row: {
        minHeight: 54,
        paddingHorizontal: 24,
        paddingVertical: 8,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },
    rowDivider: {
        height: 1,
        marginHorizontal: 24,
        backgroundColor: profileColors.border,
    },
    rowLabel: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 16,
        lineHeight: 22,
        color: profileColors.ink,
    },
    rowLabelFlex: {
        flex: 1,
        minWidth: 0,
    },
    rowHint: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: profileColors.sub,
    },
    rowValue: {
        maxWidth: '55%',
        fontFamily: fontFamilies.sansRegular,
        fontSize: 16,
        lineHeight: 22,
        color: profileColors.sub,
    },
    rowValueLong: {
        flex: 1,
        maxWidth: '100%',
        textAlign: 'right',
    },
    smallPrint: {
        marginTop: 14,
        marginHorizontal: 24,
        flexDirection: 'row',
        flexWrap: 'wrap',
        columnGap: 20,
    },
    smallPrintLink: {
        minHeight: 44,
        justifyContent: 'center',
    },
    smallPrintText: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13.5,
        lineHeight: 19,
        color: profileColors.sub,
    },
    // At the foot of the page, or after everything when that is longer.
    guest: {
        marginTop: 'auto',
        paddingTop: 20,
        marginHorizontal: 24,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },
    guestText: {
        flex: 1,
        minWidth: 0,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 14,
        lineHeight: 20,
        color: profileColors.sub,
    },
    guestButton: {
        minHeight: 44,
        maxWidth: '50%',
        paddingHorizontal: 18,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: profileColors.inkSlate,
    },
    guestButtonText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 15,
        lineHeight: 20,
        color: profileColors.white,
    },
    buttonDisabled: {
        opacity: 0.6,
    },
    modalTitle: {
        fontFamily: fontFamilies.displaySemiBold,
        fontSize: 23,
        lineHeight: 28,
        color: profileColors.ink,
    },
    modalHelper: {
        ...textStyles.bodyMuted,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 15,
        lineHeight: 22,
        color: profileColors.secondary,
    },
    contactEmailField: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        minHeight: 52,
        paddingHorizontal: 16,
        borderWidth: 1,
        borderColor: profileColors.hardBorder,
        borderRadius: radii.control,
        backgroundColor: profileColors.surface,
    },
    contactEmailText: {
        flex: 1,
        minWidth: 0,
        fontFamily: fontFamilies.sansMedium,
        fontSize: 15,
        lineHeight: 20,
        color: profileColors.ink,
    },
    modalActions: {
        flexDirection: 'row',
        justifyContent: 'flex-end',
        gap: spacing.sm,
    },
    modalButton: {
        minWidth: 88,
        minHeight: 46,
        borderRadius: radii.control,
        paddingHorizontal: spacing.md,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: profileColors.hardBorder,
        backgroundColor: profileColors.surface,
    },
    modalPrimaryButton: {
        borderColor: profileColors.inkSlate,
        backgroundColor: profileColors.inkSlate,
    },
    usernameInput: {
        minHeight: 52,
        borderWidth: 1,
        borderColor: profileColors.hardBorder,
        borderRadius: radii.control,
        paddingHorizontal: 16,
        paddingVertical: spacing.sm,
        backgroundColor: profileColors.surface,
        color: profileColors.ink,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 15,
        lineHeight: 20,
    },
    modalButtonText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 15,
        color: themeColors.text,
    },
    modalPrimaryButtonText: {
        color: profileColors.white,
    },
});

export default Profile;
