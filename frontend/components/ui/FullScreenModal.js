import { useState } from 'react';
import { Modal, Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import { cancelDialog } from '../../services/dialog';

/**
 * FullScreenModal — a whole screen that slides up from the bottom edge and
 * back down. The back button answers a question asked over it first.
 *
 * Android lays a Modal out once before its window has a size, and slides that
 * up: everything squashed into a corner. Until the real size is known, the
 * screen is given the phone's.
 */
const FullScreenModal = ({ visible, onClose, style, children }) => {
    const { width, height } = useWindowDimensions();
    const [sized, setSized] = useState(false);
    const guess = Platform.OS === 'android' && !sized;

    return (
        <Modal
            visible={visible}
            animationType="slide"
            presentationStyle="fullScreen"
            onRequestClose={() => {
                if (!cancelDialog()) onClose?.();
            }}
        >
            <View
                style={styles.fill}
                onLayout={(event) => {
                    if (event.nativeEvent.layout.width >= width / 2) setSized(true);
                }}
            >
                <View style={[style, guess ? { flex: 0, width, height } : styles.fill]}>
                    {children}
                </View>
            </View>
        </Modal>
    );
};

const styles = StyleSheet.create({
    fill: {
        flex: 1,
    },
});

export default FullScreenModal;
