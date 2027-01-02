import json
import os

import adapted_cover as ac

CLASSICS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "classics")
LANGUAGES = {"en", "zh", "zh-Hant", "ko", "fr", "es", "ar", "mn", "vi", "th", "id", "ru", "ja", "pt"}


def read(*path):
    with open(os.path.join(CLASSICS, *path), encoding="utf-8") as handle:
        return json.load(handle)


def page(width, height, **extra):
    return {"query": {"pages": [{"pageimage": "A.jpg", "original": {"width": width, "height": height}, **extra}]}}


def test_only_pictures_sharp_enough_for_the_cover():
    assert ac.page_picture(page(2790, 2712)) == ("A.jpg", 960, None)
    assert ac.page_picture(page(3000, 1000))[1] == 1920  # its sides are cut off
    assert ac.page_picture(page(300, 2000, langlinks=[{"title": "Tea"}])) == (None, 0, "Tea")
    assert ac.page_picture(page(2000, 300))[0] is None
    assert ac.page_picture({"query": {}}) == (None, 0, None)


def info(**extra):
    details = {"Artist": {"value": '<a href="//x">J. &amp; K.</a>'}, "LicenseShortName": {"value": "CC BY 2.0"}}
    return {"query": {"pages": [{"imageinfo": [{
        "mime": "image/jpeg", "thumburl": "https://thumb.wikimedia.org/a/960px-A.jpg?utm_source=x",
        "thumbwidth": 960, "thumbheight": 640, "descriptionurl": "https://commons.wikimedia.org/wiki/File:A.jpg",
        "extmetadata": details, **extra,
    }]}]}}


def test_picture_carries_its_credit():
    picture = ac.picture_from_info(info())
    assert picture["url"] == "https://thumb.wikimedia.org/a/960px-A.jpg"
    assert (picture["artist"], picture["license"]) == ("J. & K.", "CC BY 2.0")


def test_no_picture_without_a_licence_or_from_elsewhere():
    assert ac.picture_from_info(info(extmetadata={})) is None
    assert ac.picture_from_info(info(mime="image/svg+xml")) is None
    assert ac.picture_from_info(info(thumburl="https://example.com/a.jpg")) is None
    assert ac.picture_from_info({}) is None


def test_cover_text():
    request = ac.cover_text_request("大熊猫", "字" * 5000, "Korean")
    assert "in Korean" in request["system"]
    assert len(request["messages"][0]["content"]) < 1000
    assert ac.parse_cover_text('{"title": " 대왕판다 ", "subtitle": "곰."}') == {"local_title": "대왕판다", "subtitle": "곰."}
    for bad in ("", "title", "[]", '{"title": ""}', None):
        assert ac.parse_cover_text(bad) == {}


def test_episode_cover_falls_back_to_english_and_never_fails():
    book = {"covers": [{"title": "龙宫", "titles": {"en": "Palace", "ko": "용궁"}, "hooks": {"en": "Down."}}], "art": ["sea"]}
    assert ac.episode_cover(book, 1, "ko") == {"title": "龙宫", "local_title": "용궁", "subtitle": "Down.", "art": "sea"}
    # Past the prepared covers: no words yet, and the prints begin again.
    assert ac.episode_cover(book, 2, "ko") == {"title": "", "local_title": "", "subtitle": "", "art": "sea"}
    assert ac.episode_cover({}, 1, "ko")["art"] is None


def test_prepared_covers_are_in_every_language():
    pictures = read("pictures.json")
    art = os.path.join(CLASSICS, "..", "..", "..", "frontend", "assets", "data", "classics-art")
    for book in read("catalog.json"):
        assert set(book["titles"]) == LANGUAGES
        scenes, covers = read(book["id"], "scenes.json"), read(book["id"], "covers.json")
        assert len(covers) >= 14
        assert [cover["id"] for cover in covers] == [scene["id"] for scene in scenes[: len(covers)]]
        assert len({cover["title"] for cover in covers}) == len(covers)
        for cover in covers:
            assert set(cover["titles"]) == set(cover["hooks"]) == LANGUAGES, cover["id"]
            assert all(cover["titles"].values()) and all(cover["hooks"].values()), cover["id"]
        assert len(covers) <= len(pictures[book["id"]]) <= len(scenes)
        assert all(os.path.exists(os.path.join(art, f"{key}.jpg")) for key in pictures[book["id"]])
