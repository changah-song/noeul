from song_video import (
    candidates_from_payloads,
    parse_iso_duration,
    pick_video,
    song_video_key,
    song_video_query,
    still_matches,
    VIDEO_RULES_VERSION,
)


def _search(*items):
    return {
        "items": [
            {"id": {"videoId": vid}, "snippet": {"title": title, "channelTitle": channel}}
            for vid, title, channel in items
        ]
    }


def _videos(**durations):
    return {
        "items": [
            {"id": vid, "contentDetails": {"duration": duration}, "status": {"embeddable": True}}
            for vid, duration in durations.items()
        ]
    }


def test_parse_iso_duration():
    assert parse_iso_duration("PT3M45S") == 225.0
    assert parse_iso_duration("PT1H2S") == 3602.0
    assert parse_iso_duration("PT45S") == 45.0
    assert parse_iso_duration("") is None
    assert parse_iso_duration("P") is None
    assert parse_iso_duration("nonsense") is None


def test_key_and_query():
    assert song_video_key("  Through the  Night ", "IU") == "through the night|iu"
    assert song_video_key("", "IU") == ""
    assert song_video_query("밤편지", "아이유") == "아이유 밤편지"


def test_prefers_topic_audio_matching_the_lyrics_duration():
    candidates = candidates_from_payloads(
        _search(
            ("mv", "[MV] IU(아이유) _ Through the Night(밤편지)", "1theK (원더케이)"),
            ("topic", "Through the Night", "IU - Topic"),
            ("live", "IU - Through the Night (Live)", "IU Official"),
        ),
        _videos(mv="PT4M58S", topic="PT4M14S", live="PT4M30S"),
    )
    video = pick_video(candidates, "Through the Night", "IU", 254.0)
    assert video["id"] == "topic"
    assert video["duration"] == 254.0
    assert video["rules"] == VIDEO_RULES_VERSION


def test_skips_covers_and_far_off_durations():
    candidates = candidates_from_payloads(
        _search(
            ("cover", "Ditto - NewJeans (cover by someone)", "Someone"),
            ("long", "NewJeans Ditto 1 hour loop", "Loops"),
        ),
        _videos(cover="PT3M05S", long="PT1H"),
    )
    assert pick_video(candidates, "Ditto", "NewJeans", 185.0) is None


def test_html_entities_in_titles_are_decoded():
    candidates = candidates_from_payloads(
        _search(("a", "Don&#39;t Know Why", "Norah Jones - Topic")),
        _videos(a="PT3M06S"),
    )
    assert candidates[0]["title"] == "Don't Know Why"
    assert pick_video(candidates, "Don't Know Why", "Norah Jones", 186.0)["id"] == "a"


def test_not_embeddable_is_skipped():
    candidates = candidates_from_payloads(
        _search(("a", "Song", "Artist - Topic")),
        {"items": [{"id": "a", "contentDetails": {"duration": "PT3M"}, "status": {"embeddable": False}}]},
    )
    assert pick_video(candidates, "Song", "Artist", 180.0) is None


def test_traditional_and_simplified_titles_match():
    candidates = candidates_from_payloads(
        _search(
            ("other", "Some playlist of love songs", "Somebody"),
            ("trad", "周杰倫 Jay Chou【告白氣球 Love Confession】Official MV", "周杰倫 Jay Chou"),
            ("live", "周杰倫 告白氣球 現場版", "fan"),
        ),
        _videos(trad="PT3M38S", other="PT3M35S", live="PT3M40S"),
    )
    video = pick_video(candidates, "告白气球", "周杰伦", 215.0)
    assert video["id"] == "trad"
    # 現場 (live) is caught in either script.
    assert pick_video([c for c in candidates if c["id"] == "live"], "告白气球", "周杰伦", 215.0) is None


def test_gibberish_title_finds_nothing():
    # YouTube always returns something; none of it is this "song".
    candidates = candidates_from_payloads(
        _search(
            ("a", "IU - Love wins all (Official Audio)", "IU - Topic"),
            ("b", "[MV] IU(아이유) _ Through the Night(밤편지)", "1theK (원더케이)"),
            ("c", "asdf movie compilation", "TomSka"),
        ),
        _videos(a="PT4M31S", b="PT4M58S", c="PT10M"),
    )
    assert pick_video(candidates, "qwzxv plorf", "IU", None) is None
    assert pick_video(candidates, "qwzxv plorf", "", None) is None
    assert pick_video(candidates, "asdf", "", 180.0) is None  # the right words, the wrong length


def test_artist_must_match_title_or_channel():
    candidates = candidates_from_payloads(
        _search(("a", "Spring Day (Official Audio)", "Someone Else - Topic")),
        _videos(a="PT4M34S"),
    )
    assert pick_video(candidates, "Spring Day", "BTS", 274.0) is None


def test_title_matches_whole_words_only():
    candidates = candidates_from_payloads(
        _search(("a", "Lovely (Official Audio)", "Billie Eilish - Topic")),
        _videos(a="PT3M20S"),
    )
    assert pick_video(candidates, "Love", "Billie Eilish", None) is None
    assert pick_video(candidates, "Lovely", "Billie Eilish", None)["id"] == "a"


def test_artist_aliases_and_official_channels():
    candidates = candidates_from_payloads(
        _search(("a", "[MV] 밤편지 (Through the Night)", "이지금 [IU Official]")),
        _videos(a="PT4M20S"),
    )
    assert pick_video(candidates, "밤편지", "IU (아이유)", 255.0)["id"] == "a"


def test_topic_audio_under_another_language_title_needs_an_exact_duration():
    candidates = candidates_from_payloads(
        _search(("a", "Spring Day", "BTS - Topic")),
        _videos(a="PT4M34S"),
    )
    assert pick_video(candidates, "봄날", "BTS", 274.0)["id"] == "a"
    assert pick_video(candidates, "봄날", "BTS", 260.0) is None
    assert pick_video(candidates, "봄날", "BTS", None) is None


def test_song_without_artist_needs_an_official_upload_or_a_fitting_length():
    candidates = candidates_from_payloads(
        _search(("fan", "Hello - Adele (lyrics)", "random uploads")),
        _videos(fan="PT6M07S"),
    )
    assert pick_video(candidates, "Hello", "", None) is None
    assert pick_video(candidates, "Hello", "", 367.0)["id"] == "fan"


def test_far_off_duration_is_another_cut():
    candidates = candidates_from_payloads(
        _search(("a", "NewJeans (뉴진스) 'Ditto' Official MV (side A)", "HYBE LABELS")),
        _videos(a="PT5M30S"),
    )
    assert pick_video(candidates, "Ditto", "NewJeans", 185.0) is None


def test_skip_words_match_whole_words():
    candidates = candidates_from_payloads(
        _search(("a", "Alive (Official Audio)", "Sia - Topic")),
        _videos(a="PT4M23S"),
    )
    # "live" is not in "Alive".
    assert pick_video(candidates, "Alive", "Sia", 263.0)["id"] == "a"


def test_deterministic_and_ties_keep_youtube_order():
    candidates = candidates_from_payloads(
        _search(("first", "IU - 밤편지", "IU - Topic"), ("second", "IU - 밤편지", "IU - Topic")),
        _videos(first="PT4M14S", second="PT4M14S"),
    )
    picks = {pick_video(candidates, "밤편지", "IU", 254.0)["id"] for _ in range(5)}
    assert picks == {"first"}


def test_still_matches_rechecks_a_cached_video():
    good = {"id": "a", "title": "IU - 밤편지", "channel": "IU - Topic", "duration": 254.0}
    loose = {"id": "b", "title": "IU - Love wins all", "channel": "IU - Topic", "duration": 271.0}
    assert still_matches(good, "밤편지", "IU", 254.0)
    assert not still_matches(loose, "qwzxv", "IU", None)
    assert not still_matches(None, "밤편지", "IU", None)
