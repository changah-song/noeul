import { Animated, Image, StyleSheet, View } from 'react-native';

// The groove by the spine, as a share of the cover's width.
const GROOVE = 0.058;

// Wraps a book cover (any children sized to width/height) as a book: crisp
// corners (a touch rounder on the opening edge than the spine), the groove
// where the cover bends by the spine, and one soft shadow. The groove is what
// tells a book from the loose sheets of a daily read (DailyReadCover).
// shadowOpacity accepts a plain number or an Animated value so a carousel can
// fade the lift in and out.
const Book3D = ({
    width,
    height,
    radius = 2,
    shadowOpacity = 1,
    style,
    children,
}) => {
    const spineRadius = Math.max(2, Math.round(radius * 0.6));
    const edgeRadius = Math.max(spineRadius + 2, Math.round(Math.min(width, height) * 0.05));
    const corners = {
        borderTopLeftRadius: spineRadius,
        borderBottomLeftRadius: spineRadius,
        borderTopRightRadius: edgeRadius,
        borderBottomRightRadius: edgeRadius,
    };
    return (
        <View style={[{ width, height }, style]}>
            <Animated.View
                pointerEvents="none"
                style={[styles.shadow, corners, { opacity: shadowOpacity }]}
            />
            <View style={[styles.clip, corners]}>
                {children}
                <Image
                    source={require('../../assets/book-groove.png')}
                    accessible={false}
                    fadeDuration={0}
                    resizeMode="stretch"
                    style={[styles.groove, { width: Math.max(4, width * GROOVE), height }]}
                />
            </View>
        </View>
    );
};

const styles = StyleSheet.create({
    shadow: {
        // A point inside the cover, so its dark never shows along the edge.
        position: 'absolute',
        top: 1,
        left: 1,
        right: 1,
        bottom: 1,
        backgroundColor: '#0b0d12',
        shadowColor: '#000000',
        shadowOpacity: 0.14,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 6 },
        elevation: 5,
    },
    clip: {
        flex: 1,
        overflow: 'hidden',
    },
    groove: {
        position: 'absolute',
        left: 0,
        top: 0,
    },
});

export default Book3D;
