import { StyleSheet } from 'react-native';
import { fontFamilies } from '../../theme';

// Labels, text fields and buttons in Home's sheets.
export const createSheetFormStyles = (colors) => StyleSheet.create({
    label: {
        marginBottom: 6,
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 13,
        lineHeight: 18,
        color: colors.textTertiary,
    },
    input: {
        minHeight: 48,
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 14,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 15,
        color: colors.text,
        backgroundColor: colors.surface,
    },
    button: {
        minHeight: 48,
        borderRadius: 14,
    },
});
