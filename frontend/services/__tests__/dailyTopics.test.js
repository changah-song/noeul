import { TOPIC_CATEGORIES, topicForDay } from '../dailyTopics';

const day = (offset) => new Date(Date.UTC(2027, 0, 2 + offset)).toISOString().slice(0, 10);

test('a category has one topic a day, and none twice in twenty days', () => {
  ['zh', 'ko', 'en'].forEach((language) => TOPIC_CATEGORIES.forEach(({ id }) => {
    const topics = Array.from({ length: 20 }, (_, index) => topicForDay(language, id, day(index)));
    expect(topics.every(Boolean)).toBe(true);
    expect(new Set(topics).size).toBe(20);
    expect(topicForDay(language, id, day(0))).toBe(topics[0]);
  }));
});

test('no topic for a language or category without one', () => {
  expect(topicForDay('fr', 'food', day(0))).toBeNull();
  expect(topicForDay('zh', 'sport', day(0))).toBeNull();
});
