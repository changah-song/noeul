import { useCallback, useRef, useState } from 'react';
import { tapSelect } from '../services/haptics';
import { resolveTextSelection, resolveWordSelection } from '../services/readerSelection';

/**
 * useReaderLookup — lookup-panel state and native selection handlers for a
 * NativeEpubReaderView surface. Same behavior as the book reader (Read.js):
 *   • a word tap opens the dictionary panel (with a light haptic tick)
 *   • a word tap while the panel is already open ONLY closes the panel
 *   • a long-press range selection (`textSelection`) brings up the hold menu,
 *     which can open its AI explanation (`selectionExplained`)
 *   • tapping empty space (onSelectionCleared) closes the panel
 *
 * Read.js still carries its own inline copy of these handlers (they are
 * interleaved with focus-mode/settings state there); it can adopt this hook
 * later.
 *
 * @param {object}   [options]
 * @param {function} [options.onWordLookup] called with { text, sentence } for
 *   every genuine new word selection (not for panel-dismiss taps)
 * @param {function} [options.cleanText] optional surface cleanup before use
 */
const useReaderLookup = ({ onWordLookup, cleanText } = {}) => {
    const [highlightedWord, setHighlightedWord] = useState('');
    const [highlightedWordContext, setHighlightedWordContext] = useState(null);
    const [isNativeSelection, setIsNativeSelection] = useState(false);
    const [lookupPlacement, setLookupPlacement] = useState('bottom');
    const [clearSelectionToken, setClearSelectionToken] = useState(0);
    // The long-pressed text, its sentence and where it is, for the hold menu.
    const [textSelection, setTextSelection] = useState(null);
    // Its AI explanation was asked for.
    const [selectionExplained, setSelectionExplained] = useState(false);
    // The menu steps aside while the selection is dragged, and comes out of
    // where the magnifier over the finger was when it stopped.
    const [selectionMoving, setSelectionMoving] = useState(false);
    const selectionLensRef = useRef(null);

    // Refs let the native callbacks read the latest state without being
    // re-created (which would churn the native view's props).
    const lookupOpenRef = useRef(false);
    lookupOpenRef.current = !!highlightedWord || !!textSelection;
    const onWordLookupRef = useRef(onWordLookup);
    onWordLookupRef.current = onWordLookup;
    const cleanTextRef = useRef(cleanText);
    cleanTextRef.current = cleanText;

    const resetLookupState = useCallback(() => {
        setHighlightedWord('');
        setHighlightedWordContext(null);
        setIsNativeSelection(false);
        setTextSelection(null);
        setSelectionExplained(false);
    }, []);

    // Ask native to drop its current selection highlight.
    const clearNativeSelection = useCallback(() => {
        setClearSelectionToken((value) => value + 1);
    }, []);

    const dismissLookup = useCallback(() => {
        resetLookupState();
        clearNativeSelection();
    }, [clearNativeSelection, resetLookupState]);

    const handleNativeWordSelected = useCallback((event = {}) => {
        const result = resolveWordSelection(event, {
            lookupOpen: lookupOpenRef.current,
            cleanText: cleanTextRef.current,
        });
        if (result.type === 'ignore') {
            return;
        }
        if (result.type === 'dismiss') {
            dismissLookup();
            return;
        }

        tapSelect();
        onWordLookupRef.current?.({ text: result.text, sentence: result.sentence });

        setTextSelection(null);
        setIsNativeSelection(false);
        setHighlightedWord(result.text);
        setHighlightedWordContext({ sentence: result.sentence });
        setLookupPlacement(result.placement);
    }, [dismissLookup]);

    const handleNativeTextSelected = useCallback((event = {}) => {
        const result = resolveTextSelection(event);
        if (result.type !== 'select') {
            return;
        }
        setIsNativeSelection(true);
        setHighlightedWord('');
        setHighlightedWordContext(null);
        setTextSelection({
            text: result.text,
            sentence: typeof event.sentence === 'string' ? event.sentence.trim() : '',
            spineIndex: Number.isInteger(event.spineIndex) ? event.spineIndex : null,
            blockId: typeof event.blockId === 'string' ? event.blockId : null,
            start: Number.isInteger(event.sourceStartOffset) ? event.sourceStartOffset : null,
            end: Number.isInteger(event.sourceEndOffset) ? event.sourceEndOffset : null,
            ranges: Array.isArray(event.ranges) ? event.ranges : null,
            box: event.box ?? null,
            lens: selectionLensRef.current,
        });
        selectionLensRef.current = null;
        setSelectionExplained(false);
        // The explanation always opens at the bottom, like a sheet.
        setLookupPlacement('bottom');
    }, []);

    const handleSelectionDrag = useCallback((event = {}) => {
        setSelectionMoving(Boolean(event.active));
        selectionLensRef.current = event.active ? null : (event.lens ?? null);
    }, []);
    const explainSelection = useCallback(() => setSelectionExplained(true), []);

    // Native already cleared its own selection; just close the panel.
    const handleNativeSelectionCleared = resetLookupState;

    return {
        highlightedWord,
        highlightedWordContext,
        isNativeSelection,
        textSelection,
        lookupPlacement,
        clearSelectionToken,
        dismissLookup,
        selectionExplained,
        selectionMoving,
        explainSelection,
        handleSelectionDrag,
        clearNativeSelection,
        handleNativeWordSelected,
        handleNativeTextSelected,
        handleNativeSelectionCleared,
    };
};

export default useReaderLookup;
