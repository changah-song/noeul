import { api } from './client';

// A build for trying server code that isn't live yet can ask another server
// for this one call; unset (as in every release), it asks the usual one.
const BASE_URL = process.env.EXPO_PUBLIC_PLAYING_SONG_BASE_URL?.trim();

// The lyrics of the song another app is playing, and whether they suit the
// language being learned (backend/song_language.py):
// { match: 'show' | 'switch' | 'unsupported' | 'none', switchTo, song }
export const findPlayingSong = async ({ title, artist, duration, language }) => {
  const response = await api.post(
    '/songs/playing/',
    { title, artist, duration, language },
    { timeout: 20000, ...(BASE_URL ? { baseURL: BASE_URL } : null) }
  );
  const { match = 'none', switchTo = null, song = null } = response?.data ?? {};
  return { match, switchTo, song };
};
