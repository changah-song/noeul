import {
  EMPTY_SAVE_NUDGE,
  nudgeAfterLookup,
  nudgeAfterSave,
  SAVE_NUDGE_CARD_GAP_MS,
  SAVE_NUDGE_LOOKUPS,
} from '../saveNudge';

const DAY = 24 * 60 * 60 * 1000;
const lookups = (count, state = EMPTY_SAVE_NUDGE, options = {}) => {
  let current = state;
  const shown = [];
  for (let index = 0; index < count; index += 1) {
    const result = nudgeAfterLookup(current, options);
    current = result.state;
    shown.push(result.show);
  }
  return { state: current, shown };
};

describe('save nudge', () => {
  it('points at the save button once, on the first lookup after a skipped guide', () => {
    const { shown } = lookups(3, EMPTY_SAVE_NUDGE, { guideSkipped: true, now: 0 });
    expect(shown).toEqual(['coach', null, null]);
  });

  it('shows the card after the run of lookups, then rests', () => {
    const now = 10 * DAY;
    const first = lookups(SAVE_NUDGE_LOOKUPS, EMPTY_SAVE_NUDGE, { now });
    expect(first.shown.slice(-1)).toEqual(['card']);
    expect(first.shown.filter(Boolean)).toHaveLength(1);
    expect(nudgeAfterLookup(first.state, { now }).show).toBeNull();

    // Another run too soon: no card.
    const soon = lookups(SAVE_NUDGE_LOOKUPS, first.state, { now: now + DAY });
    expect(soon.shown.filter(Boolean)).toEqual([]);
    // After the gap: the second and last card.
    const later = lookups(1, soon.state, { now: now + SAVE_NUDGE_CARD_GAP_MS });
    expect(later.shown).toEqual(['card']);
    const muchLater = lookups(SAVE_NUDGE_LOOKUPS * 2, later.state, { now: now + 30 * DAY });
    expect(muchLater.shown.filter(Boolean)).toEqual([]);
  });

  it('says how many words were looked up', () => {
    const { state } = lookups(SAVE_NUDGE_LOOKUPS - 1);
    expect(nudgeAfterLookup(state, { now: 0 })).toMatchObject({ show: 'card', count: SAVE_NUDGE_LOOKUPS });
  });

  it('stops for good after a save', () => {
    const saved = nudgeAfterSave(EMPTY_SAVE_NUDGE);
    const { shown } = lookups(SAVE_NUDGE_LOOKUPS * 3, saved, { guideSkipped: true });
    expect(shown.filter(Boolean)).toEqual([]);
  });
});
