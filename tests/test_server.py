"""The files of the site."""
import json
import re

import pytest

from almanax import sky
from almanax.server import SITE

CROPS = json.loads((SITE / "crops.json").read_text(encoding="utf-8"))
EATEN = [crop for crop in CROPS if "ornamental" not in crop]


def test_the_site_is_only_files_with_addresses_from_where_it_is(client):
    """So that it can be put anywhere, in a folder of another site too."""
    assert b"Almanax" in client.get("/").data and client.get("/plan.js").headers["Content-Type"].startswith("text/javascript")
    assert client.get("/data/garden.json").status == client.get("/..%2fREADME.md").status == client.get("/x").status == 404
    for file in SITE.iterdir():
        if file.suffix in (".html", ".js", ".css", ".webmanifest"):
            text = file.read_text(encoding="utf-8")
            assert not re.search(r"""(?:src|href|from|import|ask)[=( ]*["']/""", text), file.name
            for name in re.findall(r"""(?:src="|href="|from "\./|ask\("|"src": ")([\w.-]+)["]""", text):
                assert (SITE / name).is_file(), f"{name} in {file.name}"


def test_the_sun_is_the_one_of_the_calculation():
    assert (SITE / "sun.json").read_text(encoding="utf-8") == sky.text()
    # The same file for all the years: hardly anything changes
    for ours, other in zip(sky.year(2027), sky.year(2032)):
        there = {minute: (direction, height) for minute, direction, height in other["path"]}
        assert all(abs(height - there[minute][1]) < 0.5 for minute, _, height in ours["path"] if minute in there)


def test_the_path_of_the_sun():
    months = json.loads((SITE / "sun.json").read_text(encoding="utf-8"))
    assert [each["month"] for each in months] == [*range(1, 13)]
    june, december = months[5], months[11]
    # About 5:29 to 21:57 in June with summer time, 8:36 to 16:35 in December
    assert abs(june["sunrise"] - 329) < 4 and abs(june["sunset"] - 1316) < 4
    assert abs(december["sunrise"] - 516) < 4 and abs(december["sunset"] - 995) < 4
    assert max(height for _, _, height in june["path"]) == pytest.approx(90 - sky.BELGIUM[0] + 23.3, abs=0.2)


@pytest.mark.parametrize("crop", CROPS, ids=lambda crop: crop["id"])
def test_crops_are_complete(crop):
    ids = {each["id"] for each in CROPS}
    assert crop["sun"] and set(crop["sun"]) <= {"sun", "half", "shade"}
    assert crop["harvest"] and (crop["indoor"] or crop["sow"] or crop["plant"])
    assert not crop["indoor"] or crop["plant"], "what is sown inside is planted out later"
    assert all(1 <= month <= 12 for name in ("indoor", "sow", "plant", "harvest") for month in crop[name])
    assert crop["row"] > 0 and crop["gap"] > 0 and crop["id"] not in crop["friends"] + crop["foes"]
    assert set(crop["friends"] + crop["foes"]) <= ids and not set(crop["friends"]) & set(crop["foes"])


@pytest.mark.parametrize("crop", EATEN, ids=lambda crop: crop["id"])
def test_crops_have_a_yield(crop):
    low, high = crop["yield"]
    assert 0 < low < high <= 8 and crop["group"] in ("fruit", "squash", "potato", "root", "leaf", "pod", "berry", "herb", "grain")
    assert 0 < crop.get("starch", 1) < 5 and ("starch" in crop or crop["group"] != "potato")


@pytest.mark.parametrize("crop", [each for each in CROPS if "dwarf" in each], ids=lambda crop: crop["id"])
def test_dwarf_forms_are_smaller(crop):
    dwarf = crop["dwarf"]
    assert crop["tall"] and dwarf["name"] != crop["name"]
    assert 0 < dwarf["row"] * dwarf["gap"] < crop["row"] * crop["gap"] and 0 < dwarf["yield"][0] < dwarf["yield"][1] <= crop["yield"][1]


KEEPING = json.loads((SITE / "keeping.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("crop", EATEN, ids=lambda crop: crop["id"])
def test_each_crop_can_be_kept(crop):
    advice = KEEPING[crop["id"]]
    assert advice["place"] in ("ground", "cellar", "potato", "dry", "warm", "cool", "room", "fridge", "grain")
    assert advice["time"] and advice["tip"] and 0 <= advice["months"] <= 8
    for way in advice["ways"]:
        assert way["way"] in ("freezer", "jar", "dry", "ferment", "vinegar", "jam") and way["time"] and way["how"]
    # Boiling water is only safe for what is acid
    assert crop["id"] in ("tomate", "rhubarbe", "pommier", "poirier", "cerisier", "prunier", "pecher") or "jar" not in [way["way"] for way in advice["ways"]]
