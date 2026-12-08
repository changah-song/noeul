import { shortEnglishSense } from '../contextSense';

describe('shortEnglishSense', () => {
    it('cuts a long English sense to its first clause', () => {
        expect(shortEnglishSense('To move quickly on foot; to sprint.')).toBe('To move quickly on foot');
        expect(shortEnglishSense('x'.repeat(80)).endsWith('…')).toBe(true);
    });

    it('drops a parenthesis without leaving a space before the full stop', () => {
        expect(shortEnglishSense('A branch office (of a bank).')).toBe('A branch office.');
    });
});
