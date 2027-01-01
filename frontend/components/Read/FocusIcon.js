import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

// Focus mode, drawn as what it does to the page: one line of text dark, the
// lines around it faded. The dark line is twice as thick, so it never reads
// as the ☰ menu. Plain views, as no icon set has it; `size` is the box, as
// for the icon fonts.
const UNIT = 24;

const FocusIcon = ({ size = 22, color }) => {
    const unit = size / UNIT;
    const line = (left, top, width, height, faded) => (
        <View
            style={[
                styles.line,
                {
                    left: left * unit,
                    top: top * unit,
                    width: width * unit,
                    height: height * unit,
                    borderRadius: (height * unit) / 2,
                    backgroundColor: color,
                },
                faded && styles.faded,
            ]}
        />
    );
    return (
        <View pointerEvents="none" style={{ width: size, height: size }}>
            {line(3, 4, 18, 2, true)}
            {line(3, 10, 18, 4, false)}
            {line(3, 18, 11, 2, true)}
        </View>
    );
};

const styles = StyleSheet.create({
    line: {
        position: 'absolute',
    },
    faded: {
        opacity: 0.4,
    },
});

export default memo(FocusIcon);
