import { learnedByMonth, learnedThisMonth } from '../learnedByMonth';

const now = new Date(2026, 11, 22, 15, 0);
const at = (year, month, day) => new Date(year, month, day, 12).toISOString();
const words = [
    { id: 1, word: '天气', learnedAt: at(2026, 11, 20) },
    { id: 2, word: '学习', learnedAt: at(2026, 10, 30) },
    { id: 3, word: '朋友', learnedAt: at(2026, 11, 1) },
    { id: 4, word: '先生', learnedAt: null },
    { id: 5, word: '读书', learnedAt: at(2025, 11, 5) },
];

describe('learnedByMonth', () => {
    it('groups by local month, newest month first, undated last', () => {
        const groups = learnedByMonth(words, now);
        expect(groups.map((group) => group.key)).toEqual(['2026-12', '2026-11', '2025-12', null]);
        expect(groups[0].current).toBe(true);
        expect(groups[0].words.map((word) => word.id)).toEqual([1, 3]);
        expect(groups[1].current).toBe(false);
        expect(groups[3].words.map((word) => word.id)).toEqual([4]);
    });

    it('counts only this month, not the same month last year', () => {
        expect(learnedThisMonth(words, now)).toBe(2);
        expect(learnedThisMonth([], now)).toBe(0);
    });
});
