import { useEffect, useMemo } from 'react';
import { BackHandler, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTranslation } from '../../hooks/useTranslation';
import { fontFamilies, useTheme } from '../../theme';
import { ToggleSwitch, createReaderSettingsControlStyles } from '../Read/ReaderSettingsControls';
import SyncStatusRow from '../shared/SyncStatusRow';
import PageHeader from '../ui/PageHeader';
import ThemeSwatches from './ThemeSwatches';

/** One settings row: its name, what it is set to, and a chevron if it opens something. */
const SettingRow = ({ label, value, valueStyle, onPress, chevron = !value, first = false, disabled = false, danger = false, styles, profileColors }) => (
    <>
        {first ? null : <View style={styles.rowDivider} />}
        <TouchableOpacity
            activeOpacity={0.7}
            onPress={onPress}
            disabled={disabled}
            style={[styles.row, disabled && styles.buttonDisabled]}
            accessibilityRole="button"
            accessibilityLabel={value ? `${label}, ${value}` : label}
        >
            <Text style={[styles.rowLabel, styles.rowLabelFlex, danger && { color: profileColors.danger }]} numberOfLines={2}>{label}</Text>
            {value ? <Text style={[styles.rowValue, valueStyle]} numberOfLines={1}>{value}</Text> : null}
            {chevron ? <Feather name="chevron-right" size={18} color={profileColors.sub} /> : null}
        </TouchableOpacity>
    </>
);

/**
 * SettingsPage — everything that can be set, behind the gear in Profile:
 * languages, reading, songs and the account, then the small print. `styles` and
 * `profileColors` are Profile's own. `songs` ({ following, onFollowing, app,
 * onApp }), `notification` and `recap` ({ on, setOn }) are null where a phone
 * has none. Anything that opens a sheet or asks a question is Profile's.
 */
const SettingsPage = ({
    styles,
    profileColors,
    bottomPadding,
    onClose,
    languages,
    themeMode,
    onThemeMode,
    notification,
    recap,
    onGuide,
    songs,
    account,
    onMoveBooks,
    links,
}) => {
    const { colors } = useTheme();
    const { t } = useTranslation();
    const controlStyles = useMemo(() => createReaderSettingsControlStyles(colors), [colors]);

    useEffect(() => {
        const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
            onClose();
            return true;
        });
        return () => subscription.remove();
    }, [onClose]);

    const row = (props) => <SettingRow styles={styles} profileColors={profileColors} {...props} />;
    const toggle = (name, { on, setOn }) => (
        <>
            <View style={styles.rowDivider} />
            <View style={styles.row}>
                <View style={styles.rowLabelFlex}>
                    <Text style={styles.rowLabel}>{t(`${name}.title`)}</Text>
                    <Text style={styles.rowHint}>{t(`${name}.hint`)}</Text>
                </View>
                <ToggleSwitch
                    styles={controlStyles}
                    colors={colors}
                    value={on}
                    onChange={setOn}
                    accessibilityLabel={t(`${name}.title`)}
                />
            </View>
        </>
    );
    const heading = (text, first = false) => (
        <Text style={[styles.sectionLabel, first && styles.sectionLabelFirst]} accessibilityRole="header">{text}</Text>
    );

    return (
        <View style={styles.page}>
            <PageHeader title={t('profile.settings')} onBack={onClose} />
            <ScrollView contentContainerStyle={{ paddingBottom: bottomPadding }} showsVerticalScrollIndicator={false}>
                {heading(t('write.languageLabel'), true)}
                {row({
                    first: true,
                    label: t('profile.learningLanguage'),
                    value: languages.target,
                    valueStyle: { fontFamily: fontFamilies.krSerifSemiBold },
                    onPress: languages.onTarget,
                })}
                {row({ label: t('profile.interfaceLanguage'), value: languages.interface, onPress: languages.onInterface })}

                {heading(t('profile.sectionReading'))}
                <View style={styles.row}>
                    <View style={styles.rowLabelFlex}>
                        <Text style={styles.rowLabel} numberOfLines={1}>{t('profile.appearance')}</Text>
                        <Text style={styles.rowHint}>{t(`profile.${themeMode}`)}</Text>
                    </View>
                    <ThemeSwatches value={themeMode} onChange={onThemeMode} />
                </View>
                {notification ? toggle('wordNotification', notification) : null}
                {recap ? toggle('recapNotification', recap) : null}
                {row({ label: t('guide.replay'), onPress: onGuide })}

                {songs ? (
                    <>
                        {heading(t('home.songs'))}
                        {row({
                            first: true,
                            label: t('song.playing.inviteTitle'),
                            value: songs.following ? t('song.playing.on') : t('song.playing.off'),
                            onPress: songs.onFollowing,
                        })}
                        {songs.onApp ? row({ label: t('song.musicApp.title'), value: songs.app, onPress: songs.onApp }) : null}
                    </>
                ) : null}

                {heading(t('profile.account'))}
                {account.isGuest ? row({ first: true, label: t('profile.signInOrCreate'), onPress: account.onSignIn }) : (
                    <>
                        {row({ first: true, label: t('profile.usernamePlaceholder'), value: account.name, onPress: account.onName })}
                        {account.email ? (
                            <>
                                <View style={styles.rowDivider} />
                                <View style={styles.row}>
                                    <Text style={styles.rowLabel}>{t('auth.email')}</Text>
                                    <Text style={[styles.rowValue, styles.rowValueLong]} numberOfLines={1} selectable>{account.email}</Text>
                                </View>
                            </>
                        ) : null}
                        <SyncStatusRow styles={styles} profileColors={profileColors} showDivider />
                    </>
                )}
                {row({ label: t('transfer.title'), onPress: onMoveBooks })}
                {account.isGuest ? null : (
                    <>
                        {row({
                            label: account.signingOut ? t('profile.loggingOut') : t('profile.logout'),
                            onPress: account.onSignOut,
                            disabled: account.signingOut,
                            chevron: false,
                        })}
                        {row({
                            label: account.deleting ? t('profile.deletingAccount') : t('profile.deleteAccount'),
                            onPress: account.onDelete,
                            disabled: account.deleting,
                            chevron: false,
                            danger: true,
                        })}
                    </>
                )}

                {/* For everyone, guests included: the privacy policy and a way to
                    reach us shouldn't require an account. */}
                <View style={styles.smallPrint}>
                    {[
                        ['profile.privacyPolicy', 'link', links.onPrivacy],
                        ['profile.termsOfService', 'link', links.onTerms],
                        ['profile.contact', 'button', links.onContact],
                    ].map(([key, role, onPress]) => (
                        <TouchableOpacity key={key} activeOpacity={0.7} onPress={onPress} accessibilityRole={role} style={styles.smallPrintLink}>
                            <Text style={styles.smallPrintText}>{t(key)}</Text>
                        </TouchableOpacity>
                    ))}
                </View>
            </ScrollView>
        </View>
    );
};

export default SettingsPage;
