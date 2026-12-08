// A YouTube link the reader pastes for a song the backend found no video for
// → the video id, or null. Takes the forms the share sheets and address bars
// give: youtu.be/ID, youtube.com/watch?v=ID, /shorts/ID, /embed/ID, /live/ID,
// m. and music. hosts, with or without https://, and a bare 11-character id.
// Parsed by hand: React Native's URL leaves hostname and searchParams out.

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const LINK = /^(?:https?:\/\/)?(?:www\.|m\.|music\.)?(youtu\.be|youtube\.com|youtube-nocookie\.com)(\/[^?#\s]*)?(\?[^#\s]*)?/i;

const queryParam = (query, name) => {
    const pairs = String(query || '').replace(/^\?/, '').split('&');
    for (const pair of pairs) {
        const [key, value = ''] = pair.split('=');
        if (key === name) return value;
    }
    return null;
};

export const parseYouTubeVideoId = (input) => {
    const text = String(input ?? '').trim();
    if (!text) return null;
    if (VIDEO_ID.test(text)) return text;
    const match = LINK.exec(text);
    if (!match) return null;
    const host = match[1].toLowerCase();
    const parts = (match[2] || '').split('/').filter(Boolean);
    let candidate = null;
    if (host === 'youtu.be') {
        candidate = parts[0];
    } else if (parts[0] === 'watch') {
        candidate = queryParam(match[3], 'v');
    } else if (['shorts', 'embed', 'live', 'v'].includes(parts[0])) {
        candidate = parts[1];
    }
    return candidate && VIDEO_ID.test(candidate) ? candidate : null;
};

export const YOUTUBE_LINK_PLACEHOLDER = 'https://youtu.be/…';

// The backend's video matching rules version (song_video.VIDEO_RULES_VERSION).
// A stored video found under older, looser rules is asked for again; a link
// the reader pasted ({ id, source: 'user' }) never is.
export const VIDEO_RULES_VERSION = 2;

export const needsVideoRecheck = (video) => Boolean(
    video?.id
    && video.source !== 'user'
    && !(Number(video.rules) >= VIDEO_RULES_VERSION)
);
