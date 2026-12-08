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
    compact_text,
    has_strong_match,
    looks_like_lyric,
    lyric_match,
    mark_lyric_matches,
    parse_lyric_candidates,
    rank_song_results,
    verified_lyric_results,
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


SPRING_DAY = "보고 싶다\n이렇게 말하니까 더 보고 싶다\n너희 사진을 보고 있어도\n보고 싶다"


def _song(title, artist, lyrics="la la", **extra):
    return {"id": f"x:{title}", "title": title, "artist": artist, "lyrics": lyrics, "instrumental": False, **extra}


def test_compact_text_folds_case_width_script_and_punctuation():
    assert compact_text("Through the Night!") == compact_text("through  the night")
    assert compact_text("告白氣球") == compact_text("告白气球")
    assert compact_text("ＩＵ") == "iu"


def test_looks_like_lyric():
    assert looks_like_lyric("보고 싶다 이렇게 말하니까")
    assert looks_like_lyric("cause baby now we got bad blood")
    assert looks_like_lyric("故事的小黄花从出生那年就飘着")
    assert not looks_like_lyric("봄날 BTS")
    assert not looks_like_lyric("晴天")
    assert not looks_like_lyric("a b c")  # too short to be a line


def test_lyric_match_finds_the_line_across_breaks_and_spacing():
    assert lyric_match(SPRING_DAY, "이렇게 말하니까 더 보고싶다") == "이렇게 말하니까 더 보고 싶다"
    # Typed across a line break: reported by the line it starts in.
    assert lyric_match(SPRING_DAY, "더 보고 싶다 너희 사진을") == "이렇게 말하니까 더 보고 싶다"
    assert lyric_match(SPRING_DAY, "전혀 다른 가사 한 줄입니다") is None
    assert lyric_match(SPRING_DAY, "보고") is None  # too short to mean anything
    assert lyric_match("", "이렇게 말하니까") is None


def test_lyric_match_tolerates_a_misremembered_word():
    assert lyric_match(SPRING_DAY, "이렇게 말하니까 더 보고 시퍼") == "이렇게 말하니까 더 보고 싶다"
    assert lyric_match("Cause baby, now we've got bad blood", "cause baby now weve got bad blood")
    assert lyric_match("Cause baby, now we've got bad blood", "shake it off shake it off") is None


def test_rank_puts_the_exact_title_then_lyric_lines_first_and_folds_repeats():
    query = "이렇게 말하니까 더 보고 싶다"
    songs = mark_lyric_matches([
        _song("보고 싶다", "김범수"),                   # part of the query
        _song("Other", "Someone"),
        _song("봄날", "방탄소년단", SPRING_DAY),         # the line is in its lyrics
        _song("봄날", "방탄소년단", SPRING_DAY),         # repeat
        _song("Inst", "Someone", instrumental=True),
    ], query)
    ranked = rank_song_results(songs, query)
    assert [s["title"] for s in ranked] == ["봄날", "보고 싶다", "Other"]
    assert ranked[0]["matchedLine"] == "이렇게 말하니까 더 보고 싶다"
    assert has_strong_match(songs, query)
    assert not has_strong_match(songs[:2], query)


def test_rank_title_and_artist_queries():
    songs = [_song("Love wins all", "IU"), _song("밤편지", "아이유"), _song("밤편지 (Live)", "아이유")]
    assert [s["title"] for s in rank_song_results(songs, "아이유 밤편지")][0] == "밤편지"
    # Bracketed parts don't stop an exact title match.
    songs = [_song("Other", "10CM"), _song("이 밤을 빌려 말해요 (바른연애 길잡이 X 10CM)", "10CM")]
    assert rank_song_results(songs, "이 밤을 빌려 말해요")[0]["artist"] == "10CM"
    assert rank_song_results(songs, "이 밤을 빌려 말해요")[0]["title"].startswith("이 밤을")


def test_parse_lyric_candidates():
    text = '{"songs": [{"title": "봄날", "artist": "방탄소년단"}, {"title": "봄날", "artist": "방탄소년단"}, {"title": "", "artist": "x"}]}'
    assert parse_lyric_candidates(text) == [{"title": "봄날", "artist": "방탄소년단"}]
    assert parse_lyric_candidates("not json") == []
    assert parse_lyric_candidates('{"songs": "x"}') == []


def test_verified_lyric_results_drop_songs_without_the_line():
    query = "이렇게 말하니까 더 보고 싶다"
    named = [
        [_song("Wrong", "Guess", "전혀 다른 노래")],     # named, but not the line
        [],                                             # LRCLIB doesn't have it
        [_song("봄날", "방탄소년단", SPRING_DAY, syncedLyrics="")],
    ]
    results = verified_lyric_results(named, query)
    assert [s["title"] for s in results] == ["봄날"]
    assert results[0]["matchedLine"]
