import {
  AUDIO_REVIEW_PAUSES,
  buildAudioReviewScript,
  buildAudioReviewSentencePart,
  buildAudioReviewWordPart,
  groupBySentence,
  pickSentence,
  savedWordHanja,
  savedWordMeaning,
  shortMeaning,
  spokenMeaning,
} from '../audioReview';

describe('spokenMeaning', () => {
  it('reads the gloss, a few equivalents at most', () => {
    expect(spokenMeaning({ gloss: '이름, 성함, 명칭, 평판', definition: '특정한 사람, 장소…' })).toBe('이름, 성함, 명칭');
  });

  it('falls back to the definition without a gloss', () => {
    expect(spokenMeaning({ gloss: null, definition: '1. to slope down; to dip' })).toBe('to slope down');
  });
});

describe('shortMeaning', () => {
  it('keeps the first sense without numbering or asides', () => {
    expect(shortMeaning('1. (of a road) to slope down; to dip\n2. to lower')).toBe('to slope down');
    expect(shortMeaning('주변, 가장자리')).toBe('주변, 가장자리');
  });

  it('cuts a long sense at a word break', () => {
    const long = 'a very long definition that goes on and on, describing every possible nuance of the word';
    expect(shortMeaning(long).length).toBeLessThanOrEqual(60);
    expect(long.startsWith(shortMeaning(long))).toBe(true);
  });
});

describe('pickSentence', () => {
  it('prefers the shortest reasonable sentence that has the word', () => {
    const contexts = [
      { sentence: 'The hollow was fringed with alders and ladies eardrops, a long and winding description.' },
      { sentence: 'A brook ran through the hollow.' },
      { sentence: 'Hollow.' },
      { sentence: 'She went home early that day.' },
    ];
    expect(pickSentence(contexts, 'hollow')).toBe('A brook ran through the hollow.');
  });

  it('falls back to any sentence, and to nothing', () => {
    expect(pickSentence([{ sentence: '마을 이야기입니다.' }], '호랑이')).toBe('마을 이야기입니다.');
    expect(pickSentence([], 'x')).toBeNull();
  });
});

describe('buildAudioReviewScript', () => {
  it('reads word, meaning, sentence, translation in their own voices', () => {
    const items = buildAudioReviewScript({
      word: 'hollow',
      meaning: '분지',
      sentence: 'A brook ran through the hollow.',
      translation: '시냇물이 분지를 지나 흘렀다.',
      targetLocale: 'en-US',
      interfaceLocale: 'ko-KR',
      rate: 1,
    });
    const spoken = items.filter((item) => item.text).map((item) => [item.text, item.locale]);
    expect(spoken).toEqual([
      ['hollow', 'en-US'],
      ['분지', 'ko-KR'],
      ['A brook ran through the hollow.', 'en-US'],
      ['시냇물이 분지를 지나 흘렀다.', 'ko-KR'],
    ]);
    expect(items[items.length - 1]).toEqual({ pauseMs: AUDIO_REVIEW_PAUSES.betweenWords });
  });

  it('uses the voices chosen in listen mode for each language', () => {
    const items = buildAudioReviewScript({
      word: 'hollow',
      meaning: '분지',
      targetLocale: 'en-US',
      interfaceLocale: 'ko-KR',
      rate: 1,
      voices: { 'en-US': 'en-us-x-iol-local', 'ko-KR': 'ko-KR-SMTm00' },
    });
    expect(items.filter((item) => item.text).map((item) => item.voice)).toEqual(['en-us-x-iol-local', 'ko-KR-SMTm00']);
  });

  it('repeats the word and meaning before the sentence', () => {
    const items = buildAudioReviewScript({
      word: 'hollow',
      meaning: '분지',
      sentence: 'A brook ran through the hollow.',
      targetLocale: 'en-US',
      interfaceLocale: 'ko-KR',
      rate: 1,
      repeat: 3,
    });
    expect(items.filter((item) => item.text).map((item) => item.text)).toEqual([
      'hollow', '분지', 'hollow', '분지', 'hollow', '분지', 'A brook ran through the hollow.',
    ]);
  });

  it('skips a missing sentence and translation', () => {
    const items = buildAudioReviewScript({
      word: '호랑이', meaning: 'tiger', targetLocale: 'ko-KR', interfaceLocale: 'en-US', rate: 1,
    });
    expect(items.filter((item) => item.text).map((item) => item.text)).toEqual(['호랑이', 'tiger']);
  });

  it('moves words that share a sentence next to each other', () => {
    const sentence = { a: 'S1', b: 'S2', c: 'S1', d: null, e: 'S2' };
    expect(groupBySentence(['a', 'b', 'c', 'd', 'e'], (word) => sentence[word])).toEqual(['a', 'c', 'b', 'e', 'd']);
  });

  it('splits a word into its word part and its sentence part', () => {
    const args = {
      word: 'hollow', meaning: '분지', sentence: 'A brook ran through the hollow.', translation: '시내가 분지를 지나갔다.',
      targetLocale: 'en-US', interfaceLocale: 'ko-KR', rate: 1,
    };
    const texts = (items) => items.filter((item) => item.text).map((item) => item.text);
    expect(texts(buildAudioReviewWordPart(args))).toEqual(['hollow', '분지']);
    expect(texts(buildAudioReviewSentencePart(args))).toEqual(['A brook ran through the hollow.', '시내가 분지를 지나갔다.']);
    expect(buildAudioReviewScript(args)).toEqual([...buildAudioReviewWordPart(args), ...buildAudioReviewSentencePart(args)]);
  });
});

describe('savedWordMeaning', () => {
  it('shows the cached short equivalents over a long saved sense', () => {
    expect(savedWordMeaning({
      word: 'hope',
      gloss: '바라다, 희망하다, 원하다',
      def: '(어떤 일이) 일어나기를 바라면서, 그것이 일어날지도 모른다는 기대감을 갖는 것. [that(+ 절); 또는 so 또는 (부정적) not과 함께 사용].',
    })).toBe('바라다, 희망하다, 원하다');
  });

  it('cuts a long saved sense to its first one, without grammar notes or asides', () => {
    expect(savedWordMeaning({
      def: 'idea; opinion; meaning; wish; desire; interest; fun; token of appreciation, affection etc; CL:個|个[ge4]',
    })).toBe('idea');
    expect(savedWordMeaning({
      def: '(어떤 일이) 일어나기를 바라면서, 그것이 일어날지도 모른다는 기대감을 갖는 것. [that(+ 절); 또는 so와 함께 사용].',
    })).toBe('일어나기를 바라면서, 그것이 일어날지도 모른다는 기대감을 갖는 것.');
  });

  it('keeps a saved definition that is already short', () => {
    expect(savedWordMeaning({ def: 'honesty; integrity' })).toBe('honesty; integrity');
    expect(savedWordMeaning({ def: '' })).toBe('');
  });

  it("drops a Chinese pointer's [pinyin] and Traditional half", () => {
    expect(savedWordMeaning({ language: 'zh', word: 'K金', gloss: 'see 開金|开金[kai1 jin1]' })).toBe('see 开金');
    expect(savedWordMeaning({ language: 'zh', word: 'G友', def: 'see 基友[ji1 you3]' })).toBe('see 基友');
    expect(savedWordMeaning({ language: 'zh', word: 'K金', gloss: '开金[kai1 jin1] 참조' })).toBe('开金 참조');
  });

  it('leaves brackets that are not pinyin', () => {
    expect(savedWordMeaning({ def: 'to go [informal]' })).toBe('to go [informal]');
  });
});

describe('savedWordHanja', () => {
  it("shows a Korean word's hanja", () => {
    expect(savedWordHanja({ language: 'ko', word: '학교', hanja: '學校' })).toBe('學校');
    expect(savedWordHanja({ language: 'ko', word: '것', hanja: 'N/A' })).toBe('');
  });

  it('shows no pinyin, or the word again, beside a Chinese word', () => {
    expect(savedWordHanja({ language: 'zh', word: '你好', hanja: 'nǐ hǎo' })).toBe('');
    expect(savedWordHanja({ language: 'zh', word: '你好', hanja: '你好' })).toBe('');
    expect(savedWordHanja({ language: 'zh', word: '为什么', hanja: '為什麼' })).toBe('為什麼');
  });
});
