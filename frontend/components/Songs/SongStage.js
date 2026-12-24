import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import useReduceMotion from '../../hooks/useReduceMotion';
import { MOTION } from '../ui/motion';

/**
 * SongStage — the lyrics (`children`), and the player that comes down from
 * under the header over them. The lyrics move down with it and back up, as one.
 *
 * The lyrics are laid out by the native reader, too heavy to lay out again on
 * every frame. So they are only moved, and get their new height while the
 * change is out of sight: after the way down, before the way up.
 *
 * `player` null is closed. A song that opens with its player has it there
 * from the start.
 */
const SongStage = ({ player = null, children }) => {
    const reduceMotion = useReduceMotion();
    const open = Boolean(player);
    const [mounted, setMounted] = useState(open);
    // What the player takes from the lyrics' height.
    const [room, setRoom] = useState(0);
    const heightRef = useRef(0);
    const targetRef = useRef(0);
    const openRef = useRef(open);
    openRef.current = open;
    const restingRef = useRef(open);
    // The player: 0 up under the header, 1 in place. The lyrics: how far down.
    const shown = useRef(new Animated.Value(open ? 1 : 0)).current;
    const down = useRef(new Animated.Value(0)).current;
    const [playerHeight, setPlayerHeight] = useState(0);
    // The player as it last was, while it goes away.
    const lastRef = useRef(player);
    if (player) lastRef.current = player;

    const settle = useCallback(({ still = false } = {}) => {
        const isOpen = openRef.current;
        const target = isOpen ? heightRef.current : 0;
        // Growing back, the lyrics are full height before they move.
        if (target < targetRef.current) setRoom(target);
        targetRef.current = target;
        const finish = () => {
            setRoom(target);
            if (!isOpen) {
                setMounted(false);
                heightRef.current = 0;
            }
        };
        if (still) {
            shown.stopAnimation();
            down.stopAnimation();
            shown.setValue(isOpen ? 1 : 0);
            down.setValue(target);
            finish();
            return;
        }
        const move = (value, toValue) => Animated.timing(value, {
            toValue,
            duration: MOTION.standard + 60,
            easing: MOTION.easing,
            useNativeDriver: true,
        });
        Animated.parallel([move(shown, isOpen ? 1 : 0), move(down, target)])
            .start(({ finished }) => {
                if (finished) finish();
            });
    }, [down, shown]);

    useEffect(() => {
        if (open) {
            setMounted(true);
            // Not measured yet: its first layout starts it.
            if (heightRef.current > 0) settle({ still: reduceMotion });
        } else {
            restingRef.current = false;
            if (targetRef.current > 0 || heightRef.current > 0) settle({ still: reduceMotion });
            else setMounted(false);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    const handlePlayerLayout = (event) => {
        const height = Math.round(event?.nativeEvent?.layout?.height ?? 0);
        if (height <= 0 || height === heightRef.current) return;
        heightRef.current = height;
        setPlayerHeight(height);
        if (!openRef.current) return;
        settle({ still: reduceMotion || restingRef.current });
        restingRef.current = false;
    };

    const translateY = shown.interpolate({ inputRange: [0, 1], outputRange: [-playerHeight, 0] });

    return (
        <View style={styles.stage}>
            <Animated.View
                testID="song-lyrics"
                style={[styles.lyrics, { bottom: room, transform: [{ translateY: down }] }]}
            >
                {children}
            </Animated.View>
            {mounted || open ? (
                <Animated.View
                    testID="song-player-area"
                    pointerEvents={open ? 'auto' : 'none'}
                    accessibilityElementsHidden={!open}
                    importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
                    onLayout={handlePlayerLayout}
                    // Out of sight until its height, so how far to come, is known.
                    style={[styles.player, { opacity: playerHeight > 0 || restingRef.current ? 1 : 0, transform: [{ translateY }] }]}
                >
                    {lastRef.current}
                </Animated.View>
            ) : null}
        </View>
    );
};

const styles = StyleSheet.create({
    stage: {
        flex: 1,
        overflow: 'hidden',
    },
    lyrics: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
    },
    player: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
    },
});

export default SongStage;
