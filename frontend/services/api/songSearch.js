import { api } from './client';

// Song suggestions for the song editor: the backend searches LRCLIB (free,
// no key) by title / artist and, when the query reads like a line of lyrics
// and no song matched by name, asks Genius or Claude which songs have that
// line and keeps only those whose LRCLIB lyrics really contain it. Results
// come ranked (exact title, then the lyric line, then partial matches), one
// per song. Each carries the full lyrics, so one tap fills the editor; the
// reader can still edit or paste over it.
//
// Shape: [{ id, title, artist, album, duration, lyrics, synced, syncedLyrics,
//           matchedLine? }] — matchedLine is the lyric line the query was found in.
export const searchSongs = async ({ query, language = 'ko', timeout = 12000 } = {}) => {
  const cleaned = typeof query === 'string' ? query.trim() : '';
  if (cleaned.length < 2) {
    return [];
  }
  const response = await api.post(
    '/songs/search/',
    { query: cleaned, language },
    { timeout, headers: { 'Content-Type': 'application/json' } }
  );
  const results = response?.data?.results;
  return Array.isArray(results) ? results : [];
};
