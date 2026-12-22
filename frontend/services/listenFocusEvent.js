// Whether listen mode should leave a focus-mode sentence event alone.
//
// While listening, the voice steps the beam itself through the focusNav
// command and reads the sentence the command hands back. The view's own
// onFocusSentenceChange events for those steps arrive too, and with the screen
// off they queue up and are delivered later, all at once: an event for a
// sentence at or before the one being read is one of those, and replaying it
// would send the voice backwards.
//
// A move the reader makes by hand (a swipe back, a tap on an earlier
// sentence, a page turn) is flagged `jump` by the native reader and is always
// followed, so the voice and the lit sentence never drift apart.
export const isStaleListenFocusEvent = ({ event, previous, spineIndex, starting = false }) => {
    if (starting || event?.jump) return false;
    if (previous?.spineIndex !== spineIndex) return false;
    return Number.isInteger(previous?.index) && Number.isInteger(event?.index) && event.index <= previous.index;
};
