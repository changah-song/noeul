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
import { SegmentedControl, ToggleSwitch, createReaderSettingsControlStyles } from '../components/Read/ReaderSettingsControls';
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
import { formatDate, formatNumber } from '../services/interfaceLanguage';
import {
    getActiveTargetLanguageOptionId,
    getInterfaceLanguageLabel,
    KRDICT_INTERFACE_LANGUAGE_OPTIONS,
    normalizeInterfaceLanguageCode,
    TARGET_LANGUAGE_OPTIONS,
} from '../constants/languages';
import {
    CONTACT_EMAIL,
    PRIVACY_POLICY_URL,
    TERMS_OF_SERVICE_URL,
} from '../constants/links';
import { fontFamilies, radii, spacing, textStyles, useTheme } from '../theme';
import ProfileAvatar from '../components/shared/ProfileAvatar';
import ReaderGuide from '../components/Guide/ReaderGuide';
import LevelCard from '../components/shared/LevelCard';
import SyncStatusRow from '../components/shared/SyncStatusRow';
import BookTransferSheet from '../components/shared/BookTransferSheet';
import FriendsSection from '../components/Friends/FriendsSection';
import WordStatsCard from '../components/shared/WordStatsCard';
import FinishedReads from '../components/shared/FinishedReads';
import PageStack from '../components/ui/PageStack';
import { finishedReads } from '../services/finishedReads';
import MusicAppSheet from '../components/Songs/MusicAppSheet';
import NowPlayingAccessSheet from '../components/Songs/NowPlayingAccessSheet';
import Floating from '../components/ui/Floating';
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

// One settings row: small leading icon, label, optional value, trailing chevron.
const NavRow = ({ icon, label, value, valueStyle, onPress, trailingIcon = 'chevron-right', showDivider, styles, profileColors }) => (
    <>
        {showDivider ? <View style={styles.rowDivider} /> : null}
        <TouchableOpacity
            activeOpacity={0.7}
            onPress={onPress}
            style={styles.row}
            accessibilityRole="button"
            accessibilityLabel={value ? `${label}, ${value}` : label}
        >
            {icon ? <Feather name={icon} size={19} color={profileColors.ink} /> : null}
            <Text style={[styles.rowLabel, styles.rowLabelFlex]} numberOfLines={1}>{label}</Text>
            {value ? <Text style={[styles.rowValue, valueStyle]} numberOfLines={1}>{value}</Text> : null}
            {trailingIcon ? <Feather name={trailingIcon} size={17} color={profileColors.sub} /> : null}
        </TouchableOpacity>
    </>
);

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
    // Slightly narrower segments than the reader's, so the label beside them fits.
    const controlStyles = useMemo(() => {
        const base = createReaderSettingsControlStyles(theme.colors);
        return { ...base, segment: { ...base.segment, paddingHorizontal: 7 } };
    }, [theme.colors]);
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

    const learningSince = useMemo(() => {
        if (!user?.created_at) {
            return t('profile.recently');
        }

        return formatDate(user.created_at, {
            month: 'short',
            year: 'numeric',
        }, normalizeInterfaceLanguageCode(interfaceLanguage)) || t('profile.recently');
    }, [interfaceLanguage, t, user?.created_at]);

    const identitySubtitle = isGuest
        ? t('profile.guestSubtitle')
        : (user?.email || t('profile.userSubtitle', { date: learningSince }));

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
    const openLevelAdjust = useCallback(async () => {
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

    const appearanceModes = ['light', 'sepia', 'dark'].map((mode) => ({
        value: mode,
        label: t(`profile.${mode}`),
    }));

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
    const finishedPage = showFinishedReads ? (
        <Screen backgroundColor={profileColors.bg} contentContainerStyle={styles.screenContent}>
            <FinishedReads items={finished} onOpen={openFinishedRead} onClose={closeFinishedReads} />
        </Screen>
    ) : null;

    return (
        <PageStack page={finishedPage} leaveAtOnce={leavingFinishedRef.current} backgroundColor={profileColors.bg}>
        <Screen
            backgroundColor={profileColors.bg}
            contentContainerStyle={styles.screenContent}
        >
            <ScrollView
                style={styles.pageScroller}
                contentContainerStyle={[
                    styles.pageScrollerContent,
                    // The page runs under the navigation bar; with buttons
                    // there, the account buttons at the end scroll above them.
                    { paddingBottom: PAGE_BOTTOM_PADDING + navigationButtonsInset },
                ]}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
            >
                {/* Beside the floating back button, who you are: avatar, name
                    and account line (and for an account the edit button). */}
                <View style={styles.profileHeader}>
                    <ProfileAvatar user={user} size={44} />
                    <View style={styles.profileIdentity}>
                        <Text style={styles.profileName} numberOfLines={1}>{shownName}</Text>
                        <Text style={styles.profileSubtitle} numberOfLines={1}>{identitySubtitle}</Text>
                    </View>
                    {!isGuest ? (
                        <TouchableOpacity
                            accessibilityRole="button"
                            accessibilityLabel={t('profile.editUsername')}
                            activeOpacity={0.78}
                            onPress={openNameEditor}
                            style={styles.editUsernameButton}
                        >
                            <Feather name="edit-2" size={17} color={profileColors.sub} />
                        </TouchableOpacity>
                    ) : null}
                </View>

                {/* A guest's way to an account sits right under who they are. */}
                {isGuest ? (
                    <View style={styles.accountActions}>
                        <TouchableOpacity
                            activeOpacity={0.86}
                            onPress={() => openAuthModal('signup')}
                            style={[styles.accountButton, styles.accountButtonPrimary]}
                            accessibilityRole="button"
                        >
                            <Text style={styles.accountButtonPrimaryText} numberOfLines={1}>{t('auth.createAccount')}</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            activeOpacity={0.86}
                            onPress={() => openAuthModal('signin')}
                            style={[styles.accountButton, styles.accountButtonSecondary]}
                            accessibilityRole="button"
                        >
                            <Text style={styles.accountButtonSecondaryText} numberOfLines={1}>{t('profile.signIn')}</Text>
                        </TouchableOpacity>
                    </View>
                ) : null}

                {showVocabRow ? (
                    <>
                        <Text style={styles.sectionLabel}>{t('level.title')}</Text>
                        <LevelCard
                            ownerId={activeOwnerId}
                            profileId={activeProfileId}
                            language={targetLanguage}
                            userId={isGuest ? null : user?.id}
                            onAdjust={openLevelAdjust}
                        />
                    </>
                ) : null}

                <Text style={styles.sectionLabel}>{t('wordStats.title')}</Text>
                <WordStatsCard
                    ownerId={activeOwnerId}
                    profileId={activeProfileId}
                    language={targetLanguage}
                    navigation={navigation}
                />
                <View style={[styles.card, styles.cardBelow]}>
                    <NavRow
                        icon="check-circle"
                        label={t('finishedReads.title')}
                        value={finished.length > 0 ? formatNumber(finished.length) : null}
                        onPress={openFinishedReads}
                        styles={styles}
                        profileColors={profileColors}
                    />
                </View>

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

                <Text style={styles.sectionLabel}>{t('profile.sectionLearning')}</Text>
                <View style={styles.card}>
                    <NavRow
                        icon="book"
                        label={t('profile.learningLanguage')}
                        value={activeTargetOption?.label}
                        valueStyle={styles.rowValueGlyph}
                        onPress={() => setShowTargetLanguagePicker(true)}
                        styles={styles}
                        profileColors={profileColors}
                    />
                    <NavRow
                        icon="globe"
                        label={t('profile.interfaceLanguage')}
                        value={getInterfaceLanguageLabel(interfaceLanguage)}
                        valueStyle={styles.rowValueStrong}
                        onPress={() => setShowInterfaceLanguagePicker(true)}
                        showDivider
                        styles={styles}
                        profileColors={profileColors}
                    />
                    {wordNotification.available ? (
                        <>
                            <View style={styles.rowDivider} />
                            <View style={[styles.row, styles.rowTwoLines]}>
                                <Feather name="bell" size={19} color={profileColors.ink} />
                                <View style={styles.rowLabelFlex}>
                                    <Text style={styles.rowLabel}>{t('wordNotification.title')}</Text>
                                    <Text style={styles.rowHint}>{t('wordNotification.hint')}</Text>
                                </View>
                                <ToggleSwitch
                                    styles={controlStyles}
                                    colors={theme.colors}
                                    value={wordNotification.on}
                                    onChange={wordNotification.setOn}
                                    accessibilityLabel={t('wordNotification.title')}
                                />
                            </View>
                        </>
                    ) : null}
                </View>

                <Text style={styles.sectionLabel}>{t('profile.sectionApp')}</Text>
                <View style={styles.card}>
                    <SyncStatusRow styles={styles} profileColors={profileColors} dividerBelow />
                    <View style={[styles.row, styles.rowWrap]}>
                        <Feather name="moon" size={19} color={profileColors.ink} />
                        <Text style={[styles.rowLabel, styles.rowLabelGrow]} numberOfLines={1}>{t('profile.appearance')}</Text>
                        <SegmentedControl
                            styles={controlStyles}
                            colors={theme.colors}
                            options={appearanceModes}
                            value={themeMode}
                            onChange={setThemeMode}
                            accessibilityLabel={t('profile.appearance')}
                        />
                    </View>
                    <NavRow
                        icon="smartphone"
                        label={t('transfer.title')}
                        onPress={openBookTransfer}
                        showDivider
                        styles={styles}
                        profileColors={profileColors}
                    />
                    {nowPlaying.supported ? (
                        <NavRow
                            icon="headphones"
                            label={t('song.playing.inviteTitle')}
                            value={nowPlaying.access ? t('song.playing.on') : t('song.playing.off')}
                            // Off is Android's switch too, on the same screen.
                            onPress={() => (nowPlaying.access ? openNowPlayingAccess() : setShowPlayingAccess(true))}
                            showDivider
                            styles={styles}
                            profileColors={profileColors}
                        />
                    ) : null}
                    {nowPlaying.supported && nowPlaying.access ? (
                        <NavRow
                            icon="music"
                            label={t('song.musicApp.title')}
                            value={musicApp === VIDEO ? t('song.musicApp.video') : musicApp?.appName}
                            onPress={() => setShowMusicApp(true)}
                            showDivider
                            styles={styles}
                            profileColors={profileColors}
                        />
                    ) : null}
                    <NavRow
                        icon="play-circle"
                        label={t('guide.replay')}
                        onPress={openReaderGuide}
                        showDivider
                        styles={styles}
                        profileColors={profileColors}
                    />
                </View>

                {/* Shown to everyone, guests included: the privacy policy and a way to
                    reach us shouldn't require an account. */}
                <Text style={styles.sectionLabel}>{t('profile.about')}</Text>
                <View style={styles.card}>
                    <NavRow
                        label={t('profile.privacyPolicy')}
                        onPress={() => openLink(PRIVACY_POLICY_URL)}
                        trailingIcon="external-link"
                        styles={styles}
                        profileColors={profileColors}
                    />
                    <NavRow
                        label={t('profile.termsOfService')}
                        onPress={() => openLink(TERMS_OF_SERVICE_URL)}
                        trailingIcon="external-link"
                        showDivider
                        styles={styles}
                        profileColors={profileColors}
                    />
                    <NavRow
                        label={t('profile.contact')}
                        onPress={openContactModal}
                        trailingIcon="mail"
                        showDivider
                        styles={styles}
                        profileColors={profileColors}
                    />
                </View>

                {!isGuest ? (
                    <View style={styles.accountColumn}>
                        <TouchableOpacity
                            activeOpacity={0.86}
                            onPress={() => setShowSignOutModal(true)}
                            disabled={isSigningOut}
                            style={[styles.accountButton, styles.accountButtonSecondary, styles.signOutButton, isSigningOut && styles.buttonDisabled]}
                            accessibilityRole="button"
                        >
                            <Text style={styles.logoutText}>
                                {isSigningOut ? t('profile.loggingOut') : t('profile.logout')}
                            </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            accessibilityRole="button"
                            activeOpacity={0.7}
                            onPress={() => setShowDeleteModal(true)}
                            disabled={isDeletingAccount}
                            style={[styles.deleteAccountButton, isDeletingAccount && styles.buttonDisabled]}
                        >
                            <Text style={styles.deleteAccountText}>
                                {isDeletingAccount ? t('profile.deletingAccount') : t('profile.deleteAccount')}
                            </Text>
                        </TouchableOpacity>
                    </View>
                ) : null}
            </ScrollView>
            <Floating style={styles.backFloat}>
                <TouchableOpacity
                    onPress={goBack}
                    style={styles.backButton}
                    accessibilityRole="button"
                    accessibilityLabel={t('common.back')}
                >
                    <Feather name="chevron-left" size={22} color={profileColors.ink} />
                </TouchableOpacity>
            </Floating>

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
        </Screen>
        </PageStack>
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
    backFloat: {
        position: 'absolute',
        top: 10,
        left: 16,
    },
    backButton: {
        width: 44,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
    },
    // Who you are, in the back button's row: clear of it, level with it.
    profileHeader: {
        minHeight: 48,
        marginTop: 8,
        marginLeft: 74,
        marginRight: 16,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },
    profileIdentity: {
        flex: 1,
        minWidth: 0,
    },
    profileName: {
        fontFamily: fontFamilies.displaySemiBold,
        fontSize: 20,
        lineHeight: 25,
        color: profileColors.ink,
    },
    profileSubtitle: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: profileColors.sub,
    },
    editUsernameButton: {
        width: 44,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: -10,
    },
    sectionLabel: {
        marginTop: 24,
        marginBottom: 8,
        marginHorizontal: 24,
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 13,
        lineHeight: 18,
        color: profileColors.sub,
    },
    card: {
        marginHorizontal: 24,
        borderRadius: radii.control,
        borderWidth: 1,
        borderColor: profileColors.border,
        backgroundColor: profileColors.surface,
        overflow: 'hidden',
    },
    cardBelow: {
        marginTop: 10,
    },
    row: {
        minHeight: 52,
        paddingHorizontal: 16,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },
    // Where the label and its control don't fit side by side, the control
    // drops to a second line instead of the label being cut off.
    rowWrap: {
        flexWrap: 'wrap',
        justifyContent: 'flex-end',
        rowGap: 0,
        paddingVertical: 6,
    },
    rowDivider: {
        height: 1,
        marginHorizontal: 16,
        backgroundColor: profileColors.border,
    },
    rowLabel: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 15,
        lineHeight: 20,
        color: profileColors.ink,
    },
    rowLabelFlex: {
        flex: 1,
        minWidth: 0,
    },
    rowTwoLines: {
        paddingVertical: 10,
    },
    rowHint: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 12.5,
        lineHeight: 17,
        color: profileColors.sub,
    },
    rowLabelGrow: {
        flexGrow: 1,
        paddingVertical: 10,
    },
    rowValue: {
        maxWidth: '45%',
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 15,
        lineHeight: 20,
        color: profileColors.secondary,
    },
    rowValueStrong: {
        fontFamily: fontFamilies.sansSemiBold,
        color: profileColors.secondary,
    },
    // The language being learned is named in its own script.
    rowValueGlyph: {
        fontFamily: fontFamilies.krSerifSemiBold,
        color: profileColors.secondary,
    },
    accountActions: {
        marginTop: 16,
        marginHorizontal: 24,
        flexDirection: 'row',
        gap: 10,
    },
    accountColumn: {
        marginTop: 24,
        marginHorizontal: 24,
        gap: 8,
    },
    accountButton: {
        flex: 1,
        minHeight: 46,
        borderRadius: radii.control,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 14,
    },
    accountButtonSecondary: {
        borderWidth: 1,
        borderColor: profileColors.hardBorder,
        backgroundColor: profileColors.surface,
    },
    accountButtonPrimary: {
        backgroundColor: profileColors.inkSlate,
    },
    accountButtonSecondaryText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 15,
        color: profileColors.ink,
    },
    accountButtonPrimaryText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 15,
        color: profileColors.white,
    },
    buttonDisabled: {
        opacity: 0.6,
    },
    signOutButton: {
        flex: 0,
        minHeight: 52,
    },
    logoutText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 16,
        color: profileColors.ink,
    },
    deleteAccountButton: {
        minHeight: 44,
        alignItems: 'center',
        justifyContent: 'center',
    },
    deleteAccountText: {
        fontFamily: fontFamilies.sansMedium,
        fontSize: 14,
        color: profileColors.danger,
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
