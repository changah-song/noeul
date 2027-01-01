from song_language import (
    choose_upload,
    language_shares,
    playing_queries,
    reader_match,
    same_song_by_title,
    song_language,
    sung_lines,
)

KOREAN = "오늘도 너를 생각해\n바람이 불어오면\n그대가 보고 싶어"
CHINESE = "今天我又想起你\n风吹过来的时候\n我很想见你"
JAPANESE = "今日も君を想う\n風が吹いたら\n会いたくなるの"
ENGLISH = "I think of you today\nWhen the wind is blowing\nOh baby, baby"
SPANISH = "Hoy pienso en ti otra vez\nCuando sopla el viento\nQuiero verte aquí"
ROMANISED = "oneuldo neoreul saenggakhae\nbarami bureoomyeon\ngeudaega bogo sipeo"


def song(lyrics, duration=200.0, synced="", **extra):
    return {"title": "t", "lyrics": lyrics, "duration": duration, "syncedLyrics": synced, **extra}


def timed(*lines):
    return "\n".join(f"[00:{second:02d}.00] {text}" for second, text in lines)


def language(lyrics):
    return song_language(language_shares(song(lyrics)))


def test_each_language_is_told_from_the_others():
    assert language(KOREAN) == "ko"
    assert language(CHINESE) == "zh"
    assert language(JAPANESE) == "ja"
    assert language(ENGLISH) == "en"
    assert language(SPANISH) == "other"
    assert language(ROMANISED) == "other"
    assert language("Я думаю о тебе") == "other"
    assert language("♪ ... 123") is None


def test_one_japanese_word_does_not_make_a_chinese_song_japanese():
    assert language("\n".join([CHINESE] * 4 + ["さよなら"])) == "zh"


def test_shares_add_up_to_one():
    assert abs(sum(language_shares(song(KOREAN + "\n" + ENGLISH)).values()) - 1) < 1e-9


def test_translation_under_each_line_is_not_counted():
    # The translation sorts first by letter, so order of writing has to decide.
    pairs = [(1, "오늘도 너를 생각해"), (1, "I think of you"), (5, "바람이 불어오면"), (5, "When it is windy")]
    paired = song("", synced=timed(*pairs))
    assert sung_lines(paired) == ["오늘도 너를 생각해", "바람이 불어오면"]
    assert language_shares(paired) == {"ko": 1.0}


def test_korean_song_with_english_hooks_suits_a_korean_learner():
    shares = language_shares(song(KOREAN + "\n" + "You got me looking for attention\n" * 2))
    assert reader_match(shares, "ko") == {"match": "show", "switchTo": None}


def test_song_in_another_language_noeul_teaches_says_which():
    assert reader_match({"ko": 1.0}, "en") == {"match": "switch", "switchTo": "ko"}
    assert reader_match({"en": 1.0}, "ko") == {"match": "switch", "switchTo": "en"}
    # Half English, and still a Korean song to someone learning Chinese.
    assert reader_match({"en": 0.53, "ko": 0.47}, "zh") == {"match": "switch", "switchTo": "ko"}


def test_switch_never_names_the_language_already_being_learned():
    for shares in ({"en": 0.4, "other": 0.6}, {"ko": 0.2, "ja": 0.8}, {"en": 0.45, "ko": 0.3, "ja": 0.25}):
        for learning in ("ko", "zh", "en"):
            assert reader_match(shares, learning)["switchTo"] != learning


def test_language_noeul_cannot_read_is_unsupported():
    assert reader_match({"ja": 1.0}, "zh") == {"match": "unsupported", "switchTo": None}
    assert reader_match({}, "ko") == {"match": "unsupported", "switchTo": None}


def test_upload_follows_the_language_most_agree_on():
    uploads = [song(ROMANISED), song(KOREAN, 201.0), song(KOREAN, 202.0)]
    assert choose_upload(uploads, 200.0)["lyrics"] == KOREAN


def test_upload_prefers_timed_lyrics_then_the_closest_length():
    lines = timed((1, "오늘도 너를 생각해"), (5, "바람이 불어오면"))
    uploads = [song(KOREAN, 200.0), song(KOREAN, 204.0, lines), song(KOREAN, 201.0, lines)]
    assert choose_upload(uploads, 200.0)["duration"] == 201.0


def test_another_recording_or_an_instrumental_is_not_used():
    assert choose_upload([song(KOREAN, 282.0)], 253.0) is None
    assert choose_upload([song(KOREAN, instrumental=True)], 200.0) is None
    assert choose_upload([song("")], 200.0) is None
    assert choose_upload([], None) is None


def test_queries_drop_what_players_add_to_names():
    assert playing_queries("Cupid (Twin Ver.) - Remastered", "FIFTY FIFTY, Sabrina Carpenter") == [
        {"track_name": "Cupid (Twin Ver.) - Remastered", "artist_name": "FIFTY FIFTY"},
        {"track_name": "Cupid", "artist_name": "FIFTY FIFTY"},
        {"q": "Cupid FIFTY FIFTY"},
    ]
    assert playing_queries("봄", "") == [{"track_name": "봄"}]
    assert playing_queries("(봄)", "비")[0] == {"track_name": "(봄)", "artist_name": "비"}
    assert playing_queries(" ", "IU") == []


def test_title_alone_finds_an_artist_spelled_in_another_script():
    iu, short, other = song(KOREAN, 253.0, artist="IU"), song(KOREAN, 220.0, artist="IU"), song(KOREAN, 253.0, artist="김철수")
    assert same_song_by_title([iu, short, other], "아이유", 253.5) == [iu]
    # Same script, other name: another song that happens to share the title.
    assert same_song_by_title([song(ENGLISH, 200.0, artist="Somebody")], "Coldplay", 200.0) == []
    assert same_song_by_title([iu], "아이유", None) == []
