import { needsVideoRecheck, parseYouTubeVideoId, VIDEO_RULES_VERSION } from '../youtubeLink';

describe('parseYouTubeVideoId', () => {
  it.each([
    ['https://www.youtube.com/watch?v=BzYnNdJhZQw', 'BzYnNdJhZQw'],
    ['https://youtube.com/watch?feature=share&v=BzYnNdJhZQw&t=30', 'BzYnNdJhZQw'],
    ['https://m.youtube.com/watch?v=BzYnNdJhZQw', 'BzYnNdJhZQw'],
    ['https://music.youtube.com/watch?v=BzYnNdJhZQw&list=RD', 'BzYnNdJhZQw'],
    ['https://youtu.be/BzYnNdJhZQw?si=abc', 'BzYnNdJhZQw'],
    ['youtu.be/BzYnNdJhZQw', 'BzYnNdJhZQw'],
    ['https://www.youtube.com/shorts/BzYnNdJhZQw', 'BzYnNdJhZQw'],
    ['https://www.youtube.com/embed/BzYnNdJhZQw', 'BzYnNdJhZQw'],
    ['  BzYnNdJhZQw  ', 'BzYnNdJhZQw'],
  ])('%s', (input, id) => {
    expect(parseYouTubeVideoId(input)).toBe(id);
  });

  it.each([
    '',
    null,
    'not a link',
    'https://vimeo.com/123456789',
    'https://www.youtube.com/@IU',
    'https://www.youtube.com/watch?v=short',
    'https://notyoutube.com/watch?v=BzYnNdJhZQw',
  ])('rejects %s', (input) => {
    expect(parseYouTubeVideoId(input)).toBeNull();
  });
});

describe('needsVideoRecheck', () => {
  it('asks again for videos found under older rules, never for pasted links', () => {
    expect(needsVideoRecheck({ id: 'BzYnNdJhZQw' })).toBe(true);
    expect(needsVideoRecheck({ id: 'BzYnNdJhZQw', rules: 1 })).toBe(true);
    expect(needsVideoRecheck({ id: 'BzYnNdJhZQw', rules: VIDEO_RULES_VERSION })).toBe(false);
    expect(needsVideoRecheck({ id: 'BzYnNdJhZQw', source: 'user' })).toBe(false);
    expect(needsVideoRecheck(null)).toBe(false);
    expect(needsVideoRecheck({ id: '' })).toBe(false);
  });
});
