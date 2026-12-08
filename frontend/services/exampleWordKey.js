import { savedWordMeaning } from './audioReview';

// The key a saved word's example sentence is kept under: the word and its
// short meaning (one word saved in two senses gets two sentences).
export const exampleWordKey = (word) => `${typeof word?.word === 'string' ? word.word.trim() : ''}|${savedWordMeaning(word)}`;
