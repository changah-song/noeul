import { api } from './client';

// The song reader's player: the backend finds the song's YouTube video once
// (YouTube Data API, cached for every user) and hands back its id. The
// duration of the timed lyrics helps it pick the upload they were timed to.
//
// The backend only answers with a video that is really the song (title and
// artist in the video, its length close to the lyrics' when known), and null
// when nothing is: then the reader says so and lets the reader paste a link.
//
// Shape: { id, title, channel, duration, rules } or null when nothing fits.
// A link the reader pasted is stored as { id, source: 'user' }.

// needsVideoRecheck (services/youtubeLink) says when a stored video was found
// under the backend's older, looser rules and is asked for again.

export const findSongVideo = async ({ title, artist, duration, timeout = 15000 } = {}) => {
  const cleanTitle = typeof title === 'string' ? title.trim() : '';
  if (!cleanTitle) {
    return null;
  }
  const response = await api.post(
    '/songs/video/',
    {
      title: cleanTitle,
      artist: typeof artist === 'string' ? artist.trim() : '',
      duration: Number.isFinite(duration) && duration > 0 ? duration : null,
    },
    { timeout, headers: { 'Content-Type': 'application/json' } }
  );
  const video = response?.data?.video;
  return video && typeof video.id === 'string' ? video : null;
};
