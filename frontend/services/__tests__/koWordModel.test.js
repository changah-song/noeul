/**
 * The server writes Korean readings with its own copy of the app's word model
 * (backend/adapted_reading_ko.py). Both are checked against one list, so a
 * change here that the server doesn't get fails.
 */
const { cases } = require('../../../backend/testdata/ko_word_model.json');
const { ITEM_SLOPE, wordDifficulty } = require('../levelEngine');
const { sigmoid } = require('../abilityModel');

it.each(cases.map((item, index) => [index, item]))('case %i matches the server', (_index, item) => {
  const { difficulty } = wordDifficulty({
    language: 'ko', percentile: item.percentile, levelRank: item.rank, zipf: item.zipf, loanword: item.loanword,
  });
  expect(difficulty).toBeCloseTo(item.difficulty, 5);
  Object.entries(item.known).forEach(([level, known]) => {
    expect(sigmoid(ITEM_SLOPE * (Number(level) - difficulty))).toBeCloseTo(known, 5);
  });
});
