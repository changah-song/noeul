// Which layer of transient reader chrome hardware back closes first
// (screens/Read.js): a note being written or read, the contents and notes
// list, the options dropdown, then the open lookup panel (the
// dictionary card or the long-press AI explanation), then the way back from a
// followed link, then fullscreen. Null
// when none is up, so back falls through to leaving the book.
export const readerBackLayer = ({ noteEditorOpen, noteCardOpen, contentsOpen, showMenu, lookupOpen, linkReturn, isFullscreen } = {}) => {
    if (noteEditorOpen) return 'noteEditor';
    if (noteCardOpen) return 'noteCard';
    if (contentsOpen) return 'contents';
    if (showMenu) return 'menu';
    if (lookupOpen) return 'lookup';
    if (linkReturn) return 'linkReturn';
    if (isFullscreen) return 'fullscreen';
    return null;
};
