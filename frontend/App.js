import { DefaultTheme, NavigationContainer, useNavigationContainerRef } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, View } from 'react-native';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import {
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
} from '@expo-google-fonts/inter';
import {
    Fraunces_400Regular,
    Fraunces_500Medium,
    Fraunces_400Regular_Italic,
    Fraunces_500Medium_Italic,
    Fraunces_600SemiBold,
    Fraunces_700Bold,
} from '@expo-google-fonts/fraunces';
import {
    NotoSerifKR_400Regular,
    NotoSerifKR_500Medium,
    NotoSerifKR_600SemiBold,
    NotoSerifKR_700Bold,
} from '@expo-google-fonts/noto-serif-kr';
import LocalDataDecisionModal from './components/Auth/LocalDataDecisionModal';
import BookOpeningOverlay from './components/shared/BookOpeningOverlay';
import TabFade from './components/shared/TabFade';
import DialogHost from './components/ui/DialogHost';
import { showDialog } from './services/dialog';
import MessageBarHost from './components/ui/MessageBar';
import { noteRouteShown } from './services/readerListenState';
import { listenForOpenedBookFiles } from './services/openedBookFiles';
import { listenForInviteLinks, peekPendingInvite } from './services/friends';
import { PillTabBar, tabScreenOptions } from './components/shared/TabBar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import OnboardingLayer from './components/Onboarding/OnboardingLayer';
import {
    ONBOARDING_FLOW_SEEN_KEY,
    hasCompletedOnboarding,
    markOnboardingCompleted,
} from './screens/Onboarding';
import { AppProvider, useAppContext } from './contexts/AppContext';
import { currentBookForLanguage } from './services/currentBookForLanguage';
import { LocalOwnerProvider, useLocalOwner } from './contexts/LocalOwnerContext';
import { VocabWordsProvider } from './contexts/VocabWordsContext';
import useAppSetup from './hooks/useAppSetup';
import { useBookTransferOffer } from './hooks/useBookTransfer';
import useAuth from './hooks/useAuth';
import useFriendCard from './hooks/useFriendCard';
import useReadingRecap from './hooks/useReadingRecap';
import useSavedWordsNotification from './hooks/useSavedWordsNotification';
import Home from './screens/Home';
import Learn from './screens/Learn';
import Profile from './screens/Profile';
import Read from './screens/Read';
// Write screen is shelved: kept on disk (screens/Write.js) but no longer routed.
// To un-shelf, restore this import and the <Tab.Screen name="Write"> block below.
// import Write from './screens/Write';
import { GUEST_OWNER_ID, getLocalOwnerId, isAccountUser } from './services/localDataScope';
import {
    getActiveOwnerId,
    resumeCloudSync,
    transitionLocalOwner,
} from './services/localOwnerCoordinator';
import { getLegacyMigrationStatus } from './services/localOwnerMigration';
import { applyOwnershipDecision } from './services/localOwnershipDecisions';
import { hasLocalUserData, reassignLocalUserData } from './services/localUserData';
import { accountHasCloudData } from './services/supabase';
import { getRuntimeInterfaceLanguage, loadRuntimeInterfaceLanguage } from './services/interfaceLanguage';
import { translate } from './i18n/translations';
import { getUserFacingErrorMessage } from './i18n/userFacing';
import {
    initCrashReporting,
    setCrashReportingScreen,
    setCrashReportingUser,
    wrapRoot,
} from './services/crashReporting';
import {
    installCrashReporting,
    setTelemetryScreen,
    setTelemetryUser,
    startTelemetry,
} from './services/appTelemetry';
import { DUPLICATE_CLEANUP_DELAY_MS, mergeDuplicateSavedWords } from './services/databaseSetup';
import { syncUserDataFromCloud } from './services/userDataSync';
import { requestUserDataSync, subscribeUserDataSyncRequests } from './services/userDataSyncQueue';
import NetInfo from '@react-native-community/netinfo';
import {
    getSyncStatus,
    markSyncFinished,
    markSyncStarted,
    setSyncOnline,
    setSyncOwner,
} from './services/syncStatus';
import { colors, layout, useTheme } from './theme';

const Tab = createBottomTabNavigator();
const APP_BACKGROUND = colors.bgPage;
const DEFAULT_USER_DATA_SYNC_DELAY_MS = 1500;
const PASSIVE_CONTEXT_SYNC_DELAY_MS = 30000;
const USER_DATA_SYNC_DELAY_BY_REASON = {
    'reader-visible-vocab-context': PASSIVE_CONTEXT_SYNC_DELAY_MS,
    manual: 0,
    'network-restored': 0,
};
const isStaleSyncGenerationError = (error) => (
    String(error?.message || error || '').includes('stale sync generation')
);

// A sync pass, reported to Profile's "Sync" row (services/syncStatus.js).
const syncWithStatus = async (args) => {
    const startedAt = markSyncStarted();
    try {
        const completed = await syncUserDataFromCloud(args);
        markSyncFinished({ startedAt, completed: completed === true });
        return completed;
    } catch (error) {
        markSyncFinished({ startedAt, error: isStaleSyncGenerationError(error) ? null : error });
        throw error;
    }
};

SplashScreen.preventAutoHideAsync().catch(() => {});
// Before anything renders, so crashes during startup are captured too. Sentry
// first: the telemetry handler then wraps Sentry's, so a fatal error is saved
// for the dashboard before Sentry reports it and the app closes.
initCrashReporting();
installCrashReporting();

function App() {
    return (
        <LocalOwnerProvider>
            <AppContent />
        </LocalOwnerProvider>
    );
}

export default wrapRoot(App);

function AppContent() {
    const { user, loading, signOut, updateUsername, updateProfile } = useAuth();
    const {
        activeOwnerId,
        ownershipBlocked,
        pendingOwnershipDecision,
        syncPaused,
        syncGeneration,
    } = useLocalOwner();
    const [ownerMigrationReady, setOwnerMigrationReady] = useState(false);
    const [localDataDecisionBusy, setLocalDataDecisionBusy] = useState(false);
    const { books, setBooks, currentBook, setCurrentBook, preprocessOnOpen, setPreprocessOnOpen, updateBookPreprocessed, syncCloudBooks, bookTransferShelf, loading: appSetupLoading, loadedOwnerId: appSetupOwnerId } = useAppSetup({
        ownerId: activeOwnerId,
        ownerReady: !loading && ownerMigrationReady,
        user,
    });
    const [fontsLoaded] = useFonts({
        'FFSans-Regular': Inter_400Regular,
        'FFSans-Medium': Inter_500Medium,
        'FFSans-SemiBold': Inter_600SemiBold,
        'FFSans-Bold': Inter_700Bold,
        'FFDisplay-Regular': Fraunces_400Regular,
        'FFDisplay-Medium': Fraunces_500Medium,
        'FFDisplay-Italic': Fraunces_400Regular_Italic,
        'FFDisplay-MediumItalic': Fraunces_500Medium_Italic,
        'FFDisplay-SemiBold': Fraunces_600SemiBold,
        'FFDisplay-Bold': Fraunces_700Bold,
        'FFSerif-Regular': NotoSerifKR_400Regular,
        'FFSerif-Medium': NotoSerifKR_500Medium,
        'FFSerif-SemiBold': NotoSerifKR_600SemiBold,
        'FFSerif-Bold': NotoSerifKR_700Bold,
    });

    const appOwnerStateReady = !appSetupLoading && appSetupOwnerId === activeOwnerId;
    const appReady = !loading && ownerMigrationReady && appOwnerStateReady && fontsLoaded;
    useFriendCard({ user, ownerId: activeOwnerId, books, currentBook, ready: appOwnerStateReady });

    useEffect(() => {
        SystemUI.setBackgroundColorAsync(APP_BACKGROUND).catch(() => {});
    }, []);

    useEffect(() => {
        if (appReady) {
            SplashScreen.hideAsync().catch(() => {});
            // Records startup time once per launch, then watches for UI freezes
            // and uploads queued telemetry in the background.
            startTelemetry();
        }
    }, [appReady]);

    useEffect(() => {
        if (!appReady) {
            return undefined;
        }
        const timer = setTimeout(mergeDuplicateSavedWords, DUPLICATE_CLEANUP_DELAY_MS);
        return () => clearTimeout(timer);
    }, [appReady]);

    useEffect(() => {
        setTelemetryUser(user?.id ?? null);
        setCrashReportingUser(user?.id ?? null);
    }, [user?.id]);

    useEffect(() => {
        if (!appReady) {
            return undefined;
        }

        loadRuntimeInterfaceLanguage()
            .catch((error) => {
                console.warn('[App] Failed to load interface language:', error?.message ?? error);
            });
        return undefined;
    }, [appReady]);

    useEffect(() => {
        if (loading) {
            setOwnerMigrationReady(false);
            return undefined;
        }

        let isActive = true;
        setOwnerMigrationReady(false);

        const transitionOwner = async () => {
            const previousOwnerId = getActiveOwnerId();
            const nextOwnerId = getLocalOwnerId(user);
            const authEvent = user?.id ? 'SESSION_RESTORED' : 'SIGNED_OUT';

            try {
                // Earlier versions kept an anonymous session's data under its
                // user id; it is the guest's now (local until sign-in).
                if (user?.id && !isAccountUser(user) && await hasLocalUserData(user.id)) {
                    await reassignLocalUserData(user.id, GUEST_OWNER_ID);
                }
                const migrationStatus = await getLegacyMigrationStatus({ user });
                const hasGuestData = await hasLocalUserData(GUEST_OWNER_ID);
                const hasRemoteData = hasGuestData && isAccountUser(user)
                    ? await accountHasCloudData(user.id)
                    : false;
                if (!isActive) {
                    return;
                }

                const transitionResult = await transitionLocalOwner({
                    previousOwnerId,
                    nextOwnerId,
                    authEvent,
                    user,
                    hasGuestData,
                    hasRemoteData,
                    hasLegacyDecisionRequired: migrationStatus.requiresDecision,
                });
                if (!isActive) {
                    return;
                }

                if (transitionResult.status === 'blocked') {
                    const reason = transitionResult.reason === 'guest-data'
                        ? 'Guest local data requires an explicit ownership decision before cloud sync resumes.'
                        : 'Legacy local data requires an explicit migration decision before cloud sync resumes.';
                    console.warn(`[App] ${reason}`);
                }

                setOwnerMigrationReady(true);
            } catch (error) {
                if (!isActive) {
                    return;
                }

                await transitionLocalOwner({
                    previousOwnerId,
                    nextOwnerId,
                    authEvent: `${authEvent}:ERROR`,
                    user,
                    hasGuestData: false,
                    hasRemoteData: false,
                    hasLegacyDecisionRequired: Boolean(user?.id),
                });
                if (!isActive) {
                    return;
                }

                setOwnerMigrationReady(true);
                console.warn('[App] Legacy local data migration check failed; cloud sync remains paused:', error?.message ?? error);
            }
        };

        transitionOwner();

        return () => {
            isActive = false;
        };
        // is_anonymous: signing up from an anonymous session keeps the user id.
    }, [loading, user?.id, user?.is_anonymous]);

    useEffect(() => {
        if (
            loading
            || !ownerMigrationReady
            || !appOwnerStateReady
            || ownershipBlocked
            || pendingOwnershipDecision
            || syncPaused
            || !user?.id
        ) {
            return;
        }

        if (activeOwnerId !== user.id) {
            return;
        }

        syncWithStatus({
            user,
            ownerId: activeOwnerId,
            generation: syncGeneration,
        }).catch((error) => {
            if (isStaleSyncGenerationError(error)) {
                return;
            }
            console.warn('[App] User data sync failed:', error?.message ?? error);
        });
    }, [
        activeOwnerId,
        appOwnerStateReady,
        loading,
        ownerMigrationReady,
        ownershipBlocked,
        pendingOwnershipDecision,
        syncGeneration,
        syncPaused,
        user?.id,
    ]);

    useEffect(() => {
        if (
            loading
            || !ownerMigrationReady
            || !appOwnerStateReady
            || ownershipBlocked
            || pendingOwnershipDecision
            || syncPaused
            || !user?.id
            || activeOwnerId !== user.id
        ) {
            return undefined;
        }

        let syncTimer = null;
        let scheduledSyncAt = null;
        let syncInFlight = false;
        let rerunAfterCurrentSync = false;
        const scheduleQueuedSync = (delayMs = DEFAULT_USER_DATA_SYNC_DELAY_MS) => {
            const nextRunAt = Date.now() + delayMs;
            if (syncTimer && scheduledSyncAt && scheduledSyncAt <= nextRunAt) {
                return;
            }

            if (syncTimer) {
                clearTimeout(syncTimer);
            }

            scheduledSyncAt = nextRunAt;
            syncTimer = setTimeout(runQueuedSync, Math.max(0, nextRunAt - Date.now()));
        };

        const runQueuedSync = () => {
            syncTimer = null;
            scheduledSyncAt = null;
            if (syncInFlight) {
                rerunAfterCurrentSync = true;
                return;
            }

            syncInFlight = true;
            syncWithStatus({
                user,
                ownerId: activeOwnerId,
                generation: syncGeneration,
            })
                .catch((error) => {
                    if (isStaleSyncGenerationError(error)) {
                        return;
                    }
                    console.warn('[App] Queued user data sync failed:', error?.message ?? error);
                })
                .finally(() => {
                    syncInFlight = false;
                    if (rerunAfterCurrentSync) {
                        rerunAfterCurrentSync = false;
                        scheduleQueuedSync();
                    }
                });
        };

        const unsubscribe = subscribeUserDataSyncRequests((request) => {
            scheduleQueuedSync(
                USER_DATA_SYNC_DELAY_BY_REASON[request?.reason] ?? DEFAULT_USER_DATA_SYNC_DELAY_MS
            );
        });

        return () => {
            if (syncTimer) {
                clearTimeout(syncTimer);
            }
            scheduledSyncAt = null;
            unsubscribe();
        };
    }, [
        activeOwnerId,
        appOwnerStateReady,
        loading,
        ownerMigrationReady,
        ownershipBlocked,
        pendingOwnershipDecision,
        syncGeneration,
        syncPaused,
        user,
        user?.id,
    ]);

    // A signed-in account whose data isn't active yet (a decision is pending)
    // shows nothing. A guest's anonymous session is not an account: its books
    // are the guest's and stay.
    // Whose sync Profile shows: the signed-in account once its data is active.
    useEffect(() => {
        setSyncOwner(isAccountUser(user) && activeOwnerId === user.id ? user.id : null);
    }, [activeOwnerId, user]);

    // Offline shows as such; coming back online sends what waited.
    useEffect(() => NetInfo.addEventListener((netState) => {
        const online = netState.isConnected !== false && netState.isInternetReachable !== false;
        const wasOnline = getSyncStatus().online;
        setSyncOnline(online);
        if (online && !wasOnline && getSyncStatus().pendingSince) {
            requestUserDataSync('network-restored');
        }
    }), []);

    useEffect(() => {
        if (isAccountUser(user) && activeOwnerId !== user.id) {
            setCurrentBook(null);
            setBooks([]);
        }
    }, [activeOwnerId, setBooks, setCurrentBook, user]);

    const handleOwnershipDecision = async (action) => {
        if (!pendingOwnershipDecision || localDataDecisionBusy) {
            return;
        }

        setLocalDataDecisionBusy(true);
        try {
            await applyOwnershipDecision({
                decision: pendingOwnershipDecision,
                action,
                user,
            });
        } catch (error) {
            const language = getRuntimeInterfaceLanguage();
            const translateNow = (key) => translate(language, key);
            showDialog({
                title: translateNow('localData.decisionFailedTitle'),
                body: getUserFacingErrorMessage(error, translateNow, 'localData.decisionFailedBody', language),
                confirmLabel: translateNow('common.close'),
            });
        } finally {
            setLocalDataDecisionBusy(false);
        }
    };

    useEffect(() => {
        if (
            loading
            || !ownerMigrationReady
            || !appOwnerStateReady
            || user?.id
            || activeOwnerId !== GUEST_OWNER_ID
            || ownershipBlocked
            || pendingOwnershipDecision
            || !syncPaused
        ) {
            return;
        }

        resumeCloudSync();
    }, [
        activeOwnerId,
        appOwnerStateReady,
        loading,
        ownerMigrationReady,
        ownershipBlocked,
        pendingOwnershipDecision,
        syncPaused,
        user?.id,
    ]);

    useEffect(() => {
        if (
            loading
            || !ownerMigrationReady
            || !appOwnerStateReady
            || !user?.id
            || activeOwnerId !== user.id
            || ownershipBlocked
            || pendingOwnershipDecision
            || !syncPaused
        ) {
            return;
        }

        resumeCloudSync();
    }, [
        activeOwnerId,
        appOwnerStateReady,
        loading,
        ownerMigrationReady,
        ownershipBlocked,
        pendingOwnershipDecision,
        syncPaused,
        user?.id,
    ]);

    useEffect(() => {
        if (
            loading
            || !ownerMigrationReady
            || !appOwnerStateReady
            || ownershipBlocked
            || pendingOwnershipDecision
        ) {
            return;
        }

        if (user?.id && (syncPaused || activeOwnerId !== user.id)) {
            return;
        }

        syncCloudBooks({
            user,
            ownerId: activeOwnerId,
            generation: syncGeneration,
        }).catch((error) => {
            if (isStaleSyncGenerationError(error)) {
                return;
            }
            console.warn('[App] Cloud book sync failed:', error);
        });
    }, [
        activeOwnerId,
        appOwnerStateReady,
        loading,
        ownerMigrationReady,
        ownershipBlocked,
        pendingOwnershipDecision,
        syncCloudBooks,
        syncGeneration,
        syncPaused,
        user?.id,
    ]);

    if (!appReady) {
        return null;
    }

    return (
        <AppProvider user={user}>
          <VocabWordsProvider>
            <ThemedAppShell
                books={books}
                setBooks={setBooks}
                currentBook={currentBook}
                setCurrentBook={setCurrentBook}
                setPreprocessOnOpen={setPreprocessOnOpen}
                preprocessOnOpen={preprocessOnOpen}
                user={user}
                signOut={signOut}
                updateUsername={updateUsername}
                updateProfile={updateProfile}
                updateBookPreprocessed={updateBookPreprocessed}
                bookTransferShelf={bookTransferShelf}
                pendingOwnershipDecision={pendingOwnershipDecision}
                localDataDecisionBusy={localDataDecisionBusy}
                onOwnershipDecision={handleOwnershipDecision}
            />
          </VocabWordsProvider>
        </AppProvider>
    );
}

const FROZEN_WHEN_HIDDEN = { freezeOnBlur: true };

function ThemedAppShell({
    books,
    setBooks,
    currentBook,
    setCurrentBook,
    setPreprocessOnOpen,
    preprocessOnOpen,
    user,
    signOut,
    updateUsername,
    updateProfile,
    updateBookPreprocessed,
    bookTransferShelf,
    pendingOwnershipDecision,
    localDataDecisionBusy,
    onOwnershipDecision,
}) {
    const { colors: themeColors, isDarkMode } = useTheme();
    const { targetLanguage } = useAppContext();
    // The current book follows the language being learned. This lived in
    // Home, which is frozen while hidden, so switching language and then
    // pressing Learn's "Keep reading" opened the other language's book.
    useEffect(() => {
        const next = currentBookForLanguage(books, currentBook, targetLanguage);
        if (next !== currentBook) {
            setCurrentBook(next);
        }
    }, [books, currentBook, setCurrentBook, targetLanguage]);
    const appBackground = themeColors.bgPage;
    const navigationTheme = useMemo(() => ({
        ...DefaultTheme,
        colors: {
            ...DefaultTheme.colors,
            primary: themeColors.inkSlate,
            background: appBackground,
            card: appBackground,
            text: themeColors.text,
            border: themeColors.border,
            notification: themeColors.inkSlate,
        },
    }), [appBackground, themeColors]);
    const navigationRef = useNavigationContainerRef();
    const trackScreen = useCallback(() => {
        const routeName = navigationRef.getCurrentRoute()?.name ?? null;
        setTelemetryScreen(routeName);
        setCrashReportingScreen(routeName);
        // The reader's voice pauses on a screen with no player for it.
        noteRouteShown(routeName);
    }, [navigationRef]);
    // A book opened in Noeul from another app: Home imports it, so bring
    // Home on screen (until the navigator exists, Home is where it starts).
    useEffect(() => listenForOpenedBookFiles(() => {
        if (navigationRef.isReady()) navigationRef.navigate('Home');
    }), [navigationRef]);
    // A friend's invite link: Profile's Friends section takes it from there.
    // (Before the navigator exists the invite waits; onReady shows Profile.)
    useEffect(() => listenForInviteLinks(() => {
        if (navigationRef.isReady()) navigationRef.navigate('Profile');
    }), [navigationRef]);
    const [navigationReady, setNavigationReady] = useState(false);
    const onNavigationReady = useCallback(() => {
        setNavigationReady(true);
        trackScreen();
        if (peekPendingInvite()) navigationRef.navigate('Profile');
    }, [navigationRef, trackScreen]);
    const sceneContainerStyle = useMemo(() => ({
        backgroundColor: appBackground,
    }), [appBackground]);

    useEffect(() => {
        SystemUI.setBackgroundColorAsync(appBackground).catch(() => {});
    }, [appBackground]);

    // First run: onboarding before the app. Someone who already has books
    // (an existing install updating) is marked done and never sees it.
    const [showOnboarding, setShowOnboarding] = useState(null);
    const hasBooks = Array.isArray(books) && books.length > 0;
    useEffect(() => {
        let active = true;
        (async () => {
            if (await hasCompletedOnboarding()) {
                if (active) setShowOnboarding(false);
                return;
            }
            if (hasBooks) {
                await markOnboardingCompleted();
                if (active) setShowOnboarding(false);
                return;
            }
            if (active) setShowOnboarding(true);
        })();
        return () => {
            active = false;
        };
        // Decided once per launch.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    const finishOnboarding = useCallback(() => {
        // The reader skips its first-book level prompt for people who went
        // through onboarding: the level step already covered it.
        AsyncStorage.setItem(ONBOARDING_FLOW_SEEN_KEY, '1').catch(() => {});
        setShowOnboarding(false);
    }, []);

    // Five saved words a day in the notification shade, when turned on.
    const notificationProps = {
        books,
        setBooks,
        currentBook,
        setCurrentBook,
        navigationRef,
        ready: navigationReady && showOnboarding === false && !pendingOwnershipDecision,
    };
    useSavedWordsNotification(notificationProps);
    // Where they left off, the day after, when turned on.
    useReadingRecap(notificationProps);

    // Books sent from the reader's other device, waiting for this one.
    useBookTransferOffer({
        user,
        shelf: bookTransferShelf,
        books,
        paused: showOnboarding !== false || Boolean(pendingOwnershipDecision),
        onAccept: () => navigationRef.navigate('Profile', { showBookTransfer: Date.now() }),
    });

    const app = (
        <>
            <StatusBar
                style={isDarkMode ? 'light' : 'dark'}
                backgroundColor={appBackground}
                translucent={false}
            />
            <NavigationContainer
                ref={navigationRef}
                theme={navigationTheme}
                onReady={onNavigationReady}
                onStateChange={trackScreen}
            >
                <Tab.Navigator
                    sceneContainerStyle={sceneContainerStyle}
                    backBehavior="history"
                    tabBar={(props) => <PillTabBar {...props} themeColors={themeColors} />}
                    screenOptions={(props) => tabScreenOptions(props, {
                        themeColors,
                    })}
                >
                    {/* Hidden tabs are frozen (react-native-screens): the reader
                        updates `books` on every page turn, and Home, Learn and
                        Profile catch up when shown instead of re-rendering
                        behind it. Read stays live for listen mode and the
                        reading clock. */}
                    <Tab.Screen name="Home" options={FROZEN_WHEN_HIDDEN}>
                        {props => (
                            <TabFade>
                                <Home
                                    {...props}
                                    books={books}
                                    setBooks={setBooks}
                                    currentBook={currentBook}
                                    setCurrentBook={setCurrentBook}
                                    setPreprocessOnOpen={setPreprocessOnOpen}
                                    user={user}
                                />
                            </TabFade>
                        )}
                    </Tab.Screen>
                    <Tab.Screen name="Read">
                        {props => (
                            <Read
                                {...props}
                                books={books}
                                setBooks={setBooks}
                                currentBook={currentBook}
                                preprocessOnOpen={preprocessOnOpen}
                                user={user}
                                onPreprocessComplete={(uri) => {
                                    setPreprocessOnOpen(false);
                                    updateBookPreprocessed(uri);
                                }}
                            />
                        )}
                    </Tab.Screen>
                    <Tab.Screen name="Learn" options={FROZEN_WHEN_HIDDEN}>
                        {props => (
                            <TabFade>
                                <Learn
                                    {...props}
                                    user={user}
                                    hasCurrentBook={Boolean(currentBook)}
                                />
                            </TabFade>
                        )}
                    </Tab.Screen>
                    {/* Write tab shelved — see the commented-out import above to un-shelf. */}
                    <Tab.Screen name="Profile" options={FROZEN_WHEN_HIDDEN}>
                        {props => (
                            <TabFade>
                                <Profile
                                    {...props}
                                    user={user}
                                    books={books}
                                    currentBook={currentBook}
                                    bookTransferShelf={bookTransferShelf}
                                    signOut={signOut}
                                    updateUsername={updateUsername}
                                    updateProfile={updateProfile}
                                />
                            </TabFade>
                        )}
                    </Tab.Screen>
                </Tab.Navigator>
            </NavigationContainer>
            {/* Above the tab bar; the reader and open sheets bring their own. */}
            <MessageBarHost colors={themeColors} bottom={layout.tabBarHeight + 24} />
            <BookOpeningOverlay />
            {/* iOS can't open a Modal while another is closing, so it is drawn in place there. */}
            <DialogHost colors={themeColors} inline={Platform.OS === 'ios'} />
            <LocalDataDecisionModal
                decision={pendingOwnershipDecision}
                user={user}
                busy={localDataDecisionBusy}
                onResolve={onOwnershipDecision}
            />
        </>
    );

    return (
        <>
            {/* One storage read first; the page colour avoids a black flash. */}
            {showOnboarding === false ? app : <View style={{ flex: 1, backgroundColor: appBackground }} />}
            <OnboardingLayer
                visible={showOnboarding === true}
                onDone={finishOnboarding}
                backgroundColor={appBackground}
                isDarkMode={isDarkMode}
            />
        </>
    );
}
