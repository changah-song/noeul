import { normalizeBookLanguage } from '../constants/languages';

// How a saved word is read aloud, shown under it in Learn, on the flashcards
// and on the printed worksheet: pinyin for Chinese, the dictionary's IPA for
// English, and a syllable-by-syllable romanization for Korean.

const HANGUL_BASE_CODE = 0xAC00;
const HANGUL_END_CODE = 0xD7A3;
const HANGUL_INITIALS = [
  'g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's',
  'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h',
];
const HANGUL_VOWELS = [
  'a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa',
  'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i',
];
const HANGUL_FINALS = [
  '', 'k', 'k', 'k', 'n', 'n', 'n', 't', 'l', 'k',
  'm', 'l', 'l', 'l', 'p', 'l', 'm', 'p', 'p', 't',
  't', 'ng', 't', 't', 'k', 't', 'p', 't',
];

const cleanText = (value) => (typeof value === 'string' ? value.trim() : '');

const romanizeHangulSyllable = (character) => {
  const code = character.codePointAt(0);
  if (!Number.isFinite(code) || code < HANGUL_BASE_CODE || code > HANGUL_END_CODE) {
    return null;
  }

  const offset = code - HANGUL_BASE_CODE;
  const initialIndex = Math.floor(offset / 588);
  const vowelIndex = Math.floor((offset % 588) / 28);
  const finalIndex = offset % 28;

  return `${HANGUL_INITIALS[initialIndex] ?? ''}${HANGUL_VOWELS[vowelIndex] ?? ''}${HANGUL_FINALS[finalIndex] ?? ''}`;
};

export const romanizeKoreanText = (value) => {
  const text = cleanText(value);
  let hasHangul = false;
  let previousWasHangul = false;
  let result = '';

  Array.from(text).forEach((character) => {
    const romanized = romanizeHangulSyllable(character);
    if (romanized) {
      result += `${previousWasHangul ? '-' : ''}${romanized}`;
      hasHangul = true;
      previousWasHangul = true;
      return;
    }

    result += character;
    previousWasHangul = false;
  });

  return hasHangul ? result : '';
};

// Some saved Chinese words carry their pinyin in the hanja field (革命 "gé
// mìng"); with nothing else to go on, that is the reading.
const chineseReadingInHanja = (word) => {
  const hanja = cleanText(word?.hanja);
  return normalizeBookLanguage(word?.language ?? 'ko') === 'zh'
    && hanja && !/[\u3400-\u9fff]/.test(hanja) && hanja !== 'N/A'
    ? hanja
    : '';
};

export const getWordReading = (word) => (
  cleanText(word?.romanization)
  || cleanText(word?.pronunciation)
  || cleanText(word?.pinyin)
  || cleanText(word?.ipa)
  || chineseReadingInHanja(word)
  || (normalizeBookLanguage(word?.language ?? 'ko') === 'ko' ? romanizeKoreanText(word?.word) : '')
);

// The reading as it is printed: IPA between slashes, the others as they are.
export const formatWordReading = (reading, language) => {
  const text = cleanText(reading);
  if (!text || normalizeBookLanguage(language ?? 'ko') !== 'en') {
    return text;
  }
  const bare = text.replace(/^[/[]+|[/\]]+$/g, '').trim();
  return bare ? `/${bare}/` : '';
};
