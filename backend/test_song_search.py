from song_search import (
    SongSearchCache,
    consensus_duration,
    consolidate_timed_uploads,
    fold_zh,
    lrc_line_times,
    same_timing,
    genius_hit_to_song,
    lrclib_result_to_song,
    merge_song_results,
    normalize_song_query,
)


def test_normalize_song_query_collapses_whitespace_and_rejects_short_input():
    assert normalize_song_query("  봄날   방탄소년단 ") == "봄날 방탄소년단"
    assert normalize_song_query("a") == ""
    assert normalize_song_query(None) == ""
    assert len(normalize_song_query("x" * 500)) == 200


def test_lrclib_result_maps_to_the_client_shape():
    song = lrclib_result_to_song({
        "id": 9584202, "trackName": "봄날", "artistName": "방탄소년단",
        "albumName": "YOU NEVER WALK ALONE", "duration": 273.0, "instrumental": False,
        "plainLyrics": "보고 싶다\n이렇게 말하니까", "syncedLyrics": "[00:12.00] 보고 싶다",
    })
    assert song == {
        "id": "lrclib:9584202", "title": "봄날", "artist": "방탄소년단",
        "album": "YOU NEVER WALK ALONE", "duration": 273.0,
        "lyrics": "보고 싶다\n이렇게 말하니까", "synced": True, "syncedLyrics": "[00:12.00] 보고 싶다",
        "instrumental": False, "source": "lrclib",
    }
    assert lrclib_result_to_song({"artistName": "x"}) is None
    assert lrclib_result_to_song("junk") is None


def test_genius_hit_maps_without_lyrics():
    song = genius_hit_to_song({"result": {"id": 1, "title": "Spring Day", "primary_artist": {"name": "BTS"}}})
    assert song["id"] == "genius:1" and song["artist"] == "BTS" and song["lyrics"] == ""
    assert genius_hit_to_song({"result": {}}) is None


def test_merge_drops_repeats_instrumentals_and_lyricless_and_caps_results():
    with_lyrics = [
        {"title": "봄날", "artist": "BTS", "lyrics": "x", "instrumental": False},
        {"title": "봄날", "artist": "bts", "lyrics": "y", "instrumental": False},  # repeat (case)
        {"title": "Inst", "artist": "BTS", "lyrics": "z", "instrumental": True},
        {"title": "Empty", "artist": "BTS", "lyrics": "", "instrumental": False},
    ]
    later = [{"title": "봄날", "artist": "BTS", "lyrics": "w"}, {"title": "DNA", "artist": "BTS", "lyrics": "v"}]
    merged = merge_song_results(with_lyrics, later, limit=2)
    assert [s["title"] for s in merged] == ["봄날", "DNA"]
    assert merged[0]["lyrics"] == "x"


def test_cache_expires_and_evicts_oldest():
    cache = SongSearchCache(ttl_seconds=10, max_entries=2)
    cache.put("a", [{"title": "A"}], now=0)
    assert cache.get("a", now=5) == [{"title": "A"}]
    assert cache.get("a", now=11) is None
    cache.put("b", [], now=20)
    cache.put("c", [], now=21)
    cache.put("d", [], now=22)  # evicts b, the oldest
    assert cache.get("b", now=23) is None
    assert cache.get("c", now=23) == []


def _upload(id_, title, artist, duration, synced, lyrics="x"):
    return {
        "id": f"lrclib:{id_}", "title": title, "artist": artist, "album": "",
        "duration": duration, "lyrics": lyrics, "synced": bool(synced),
        "syncedLyrics": synced, "instrumental": False, "source": "lrclib",
    }


STUDIO = "[00:29.39] 故事的小黃花\n[00:32.80] 從出生那年就飄著\n[01:10.00] 刮風這天\n[04:22.79] 我淋著雨"
STUDIO_SIMPLIFIED = "[00:29.40] 故事的小黄花\n[00:32.81] 从出生那年就飘着\n[01:10.01] 刮风这天\n[04:22.80] 我淋着雨"
LIVE = "[00:12.00] 故事的小黃花\n[00:15.40] 從出生那年就飄著\n[00:52.00] 刮風這天\n[04:05.00] 我淋著雨"


def test_fold_zh_maps_traditional_to_simplified():
    assert fold_zh("周杰倫 告白氣球") == "周杰伦 告白气球"
    assert fold_zh("봄날 Spring Day") == "봄날 Spring Day"


def test_lrc_line_times_skips_blank_lines_and_folds_scripts():
    lines = lrc_line_times("[ar:周杰倫]\n[00:01.50] 告白氣球!\n[00:03.00]\n[00:04.25][01:00.00] 你說")
    assert lines == [(1.5, "告白气球"), (4.25, "你说"), (60.0, "你说")]


def test_same_timing_matches_across_scripts_but_not_a_live_cut():
    studio, simplified, live = (lrc_line_times(text) for text in (STUDIO, STUDIO_SIMPLIFIED, LIVE))
    assert same_timing(studio, simplified)
    assert not same_timing(studio, live)


def test_consensus_duration_ignores_uploads_shorter_than_the_lyrics():
    # 晴天: one timing uploaded as 182, 220, 260, 270, 270.5, 316 seconds.
    assert consensus_duration([182, 220, 260, 270, 270.5, 316], 263.8) == 270.25
    assert consensus_duration([182, 220], 263.8) is None
    assert consensus_duration([None, "x"], 10) is None


def test_consolidate_picks_the_agreed_timing_and_a_duration_that_fits():
    songs = [
        # Search ranks a re-upload with a wrong duration first.
        _upload(1, "晴天", "周杰倫", 182.0, STUDIO),
        _upload(2, "晴天", "周杰伦", 270.0, STUDIO_SIMPLIFIED),
        _upload(3, "晴天", "周杰倫", 269.0, STUDIO),
        _upload(4, "晴天", "周杰倫", 250.0, LIVE),
        _upload(5, "稻香", "周杰倫", 223.0, ""),
    ]
    results = consolidate_timed_uploads(songs)
    assert [song["title"] for song in results] == ["晴天", "稻香"]
    assert results[0]["id"] == "lrclib:1"
    assert results[0]["syncedLyrics"] == STUDIO
    assert results[0]["duration"] == 269.5
    # Untimed songs pass through unchanged.
    assert results[1]["duration"] == 223.0


def test_consolidate_prefers_the_bigger_timing_group():
    songs = [
        _upload(1, "晴天", "周杰倫", 250.0, LIVE),
        _upload(2, "晴天", "周杰倫", 270.0, STUDIO),
        _upload(3, "晴天", "周杰倫", 270.0, STUDIO_SIMPLIFIED),
    ]
    (song,) = consolidate_timed_uploads(songs)
    assert song["id"] == "lrclib:2"
    assert song["duration"] == 270.0
