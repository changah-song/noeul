import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import {
    addHost,
    getMessage,
    hideMessage,
    subscribeHosts,
    subscribeMessage,
    topHost,
} from '../../services/messageBar';
import usePresence from '../../hooks/usePresence';
import useReduceMotion from '../../hooks/useReduceMotion';
import { fontFamilies } from '../../theme';
import { MOTION } from './motion';

/**
 * MessageBarHost — where services/messageBar.js messages appear: an ink bar
 * just above `bottom`, with one optional button. Several can be mounted (the
 * app's, the reader's, an open sheet's); only the newest `active` one draws.
 */
const MessageBarHost = ({ colors, bottom = 0, active = true }) => {
    const styles = useMemo(() => createStyles(colors), [colors]);
    const reduceMotion = useReduceMotion();
    const hostRef = useRef({}).current;
    const [isTop, setIsTop] = useState(false);
    const [message, setMessage] = useState(getMessage);

    useEffect(() => {
        const update = () => setIsTop(topHost() === hostRef);
        const unsubscribe = subscribeHosts(update);
        const remove = active ? addHost(hostRef) : null;
        update();
        return () => {
            unsubscribe();
            remove?.();
        };
    }, [active, hostRef]);
    useEffect(() => {
        setMessage(getMessage());
        return subscribeMessage(setMessage);
    }, []);

    const visible = Boolean(message) && isTop;
    const { mounted, progress } = usePresence(visible, {
        duration: MOTION.standard,
        easing: MOTION.easing,
        reduceMotion,
    });
    // The words stay in the bar while it fades out.
    const lastRef = useRef(message);
    if (message) lastRef.current = message;
    const shown = lastRef.current;

    const announced = visible ? message.id : null;
    useEffect(() => {
        // Android reads the live region out; iOS has to be told.
        if (announced != null && Platform.OS === 'ios') {
            AccessibilityInfo.announceForAccessibility?.(lastRef.current?.text ?? '');
        }
    }, [announced]);

    if (!mounted || !shown) return null;

    const runAction = () => {
        hideMessage(shown.id);
        shown.onAction?.();
    };

    return (
        <Animated.View
            pointerEvents={visible ? 'box-none' : 'none'}
            style={[
                styles.wrap,
                {
                    bottom: bottom + 16,
                    opacity: progress,
                    transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }],
                },
            ]}
        >
            <View style={styles.bar} accessibilityLiveRegion="polite" testID="message-bar">
                <Text style={styles.text}>{shown.text}</Text>
                {shown.actionLabel ? (
                    <TouchableOpacity
                        onPress={runAction}
                        style={styles.action}
                        activeOpacity={0.6}
                        accessibilityRole="button"
                        accessibilityLabel={shown.actionLabel}
                    >
                        <Text style={styles.actionText}>{shown.actionLabel}</Text>
                    </TouchableOpacity>
                ) : null}
            </View>
        </Animated.View>
    );
};

const createStyles = (colors) => StyleSheet.create({
    wrap: {
        position: 'absolute',
        left: 16,
        right: 16,
        alignItems: 'center',
        zIndex: 60,
        elevation: 24,
    },
    bar: {
        width: '100%',
        maxWidth: 480,
        minHeight: 48,
        flexDirection: 'row',
        alignItems: 'center',
        borderRadius: 16,
        paddingLeft: 16,
        paddingRight: 16,
        backgroundColor: colors.inkSlate,
    },
    text: {
        flex: 1,
        paddingVertical: 12,
        fontFamily: fontFamilies.sansMedium,
        fontSize: 14,
        lineHeight: 20,
        color: colors.white,
    },
    action: {
        minHeight: 48,
        marginRight: -8,
        paddingHorizontal: 8,
        marginLeft: 8,
        justifyContent: 'center',
    },
    actionText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 14,
        lineHeight: 20,
        color: colors.white,
        textDecorationLine: 'underline',
    },
});

export default memo(MessageBarHost);
