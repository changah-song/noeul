import {
    contextSenseDisplay,
    contextSenseKey,
    contextSenseRequest,
    sameMeaning,
    shortEnglishSense,
    shownMeaning,
} from '../contextSense';

describe('contextSenseKey', () => {
    it('keys a word in its sentence per book and interface language', () => {
        expect(contextSenseKey({ bookLanguage: 'en', interfaceLanguage: 'ko', word: ' bank ', sentence: 'By the bank.' }))
            .toBe('en|ko|bank|By the bank.');
    });

    it('asks nothing without a word, a sentence or a supported book language', () => {
        expect(contextSenseKey({ bookLanguage: 'en', interfaceLanguage: 'ko', word: 'bank', sentence: '' })).toBeNull();
        expect(contextSenseKey({ bookLanguage: 'en', interfaceLanguage: 'ko', word: 'N/A', sentence: 'x' })).toBeNull();
        expect(contextSenseKey({ bookLanguage: 'ja', interfaceLanguage: 'ko', word: 'x', sentence: 'x' })).toBeNull();
    });
});

describe('contextSenseRequest', () => {
    it('tells the server which English entry the panel shows', () => {
        expect(contextSenseRequest({
            bookLanguage: 'en',
            interfaceLanguage: 'ko',
            word: 'bank',
            sentence: 'We sat on the bank.',
            entry: { pos: 'noun', gloss: '은행' },
        })).toEqual({
            word: 'bank',
            sentence: 'We sat on the bank.',
            language: 'ko',
            book_language: 'en',
            pos: 'noun',
            gloss: '은행',
        });
    });

    it('sends the script for Chinese and nothing extra for Korean', () => {
        expect(contextSenseRequest({
            bookLanguage: 'zh', interfaceLanguage: 'en', word: '行', sentence: '他在银行工作。', script: 'zh-Hans',
        })).toMatchObject({ book_language: 'zh', script: 'zh-Hans' });
        const ko = contextSenseRequest({
            bookLanguage: 'ko', interfaceLanguage: 'en', word: '부처', sentence: '부처가 함께 살았다.', entry: { pos: '명사' },
        });
        expect(ko).toEqual({ word: '부처', sentence: '부처가 함께 살았다.', language: 'en', book_language: 'ko' });
    });
});

describe('what the panel shows', () => {
    it('reads the first meaning shown for each language', () => {
        expect(shownMeaning('ko', { definition: 'Buddha' })).toBe('Buddha');
        expect(shownMeaning('zh', { definition: 'to walk; to go' })).toBe('to walk');
        expect(shownMeaning('en', { definition: 'An institution.\nA branch.', gloss: '은행' })).toBe('은행');
        expect(shownMeaning('en', { definition: 'An institution; a bank (finance).\nA branch.' })).toBe('An institution');
    });

    it('shows the picked sense with its hanja, reading or entry equivalents', () => {
        expect(contextSenseDisplay('ko', { transWord: 'married couple', origin: '夫妻' }))
            .toEqual({ meaning: 'married couple', detail: '夫妻' });
        expect(contextSenseDisplay('ko', { transWord: 'Buddha', origin: 'N/A' })).toEqual({ meaning: 'Buddha', detail: '' });
        expect(contextSenseDisplay('zh', { definition: '行业', english: 'profession', pinyin: 'háng' }))
            .toEqual({ meaning: '行业', detail: 'háng' });
        expect(contextSenseDisplay('en', { gloss: '둑', definition: '강가.', english: 'An edge of a river.' }))
            .toEqual({ meaning: '둑', detail: '강가.' });
        expect(contextSenseDisplay('en', { gloss: null, definition: null, english: 'A branch office (of a bank).' }))
            .toEqual({ meaning: 'A branch office.', detail: '' });
        expect(contextSenseDisplay('ko', null)).toBeNull();
        expect(contextSenseDisplay('ko', { transWord: 'N/A' })).toBeNull();
    });

    it('treats meanings that differ only in punctuation as the same', () => {
        expect(sameMeaning('married couple.', 'Married couple')).toBe(true);
        expect(sameMeaning('둑', '은행')).toBe(false);
        expect(sameMeaning('', '')).toBe(false);
    });

    it('cuts a long English sense to its first clause', () => {
        expect(shortEnglishSense('To move quickly on foot; to sprint.')).toBe('To move quickly on foot');
        expect(shortEnglishSense('x'.repeat(80)).endsWith('…')).toBe(true);
    });
});
