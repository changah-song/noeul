import { memo, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { fontFamilies, serifForText } from '../../theme';
import { songColor } from '../../services/coverTint';

/** PlayingCover — the cover of the song on the phone, or its first letter on its colour. */
const PlayingCover = ({ song, size, radius }) => {
    const [failedUri, setFailedUri] = useState(null);
    const frame = { width: size, height: size, borderRadius: radius };
    if (song.art && failedUri !== song.art) {
        return (
            <Image
                source={{ uri: song.art }}
                style={frame}
                onError={() => setFailedUri(song.art)}
                accessibilityIgnoresInvertColors
            />
        );
    }
    return (
        <View style={[styles.tile, frame, { backgroundColor: song.color ?? songColor(song.title) }]}>
            <Text style={[styles.letter, { fontSize: size * 0.45, lineHeight: size * 0.6 }, serifForText(song.title)]} numberOfLines={1}>
                {[...song.title][0] || '♪'}
            </Text>
        </View>
    );
};

const styles = StyleSheet.create({
    tile: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    letter: {
        fontFamily: fontFamilies.krSerifSemiBold,
        color: '#ffffff',
        includeFontPadding: false,
    },
});

export default memo(PlayingCover);
