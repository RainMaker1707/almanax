"""The page under fingers, and the garden kept in the browser or in a file."""
import json
import time

import pytest

from test_page import outline, put

BED = """garden.outline = [[-8, -6], [8, -6], [8, 6], [-8, 6]];
    garden.zones = [{ id: 'z', kind: 'bed', name: 'Z', crops: [], points: [[-2, -1], [2, -1], [2, 1], [-2, 1]] }];"""
VIEW = "document.querySelector('.world').getAttribute('transform')"


@pytest.fixture
def garden(phone):
    put(phone, BED)
    phone.browser.run("import('/plan.js').then(({ fit }) => fit())")
    return phone


def scale(page):
    return page.browser.run(f"Number({VIEW}.match(/scale\\(([\\d.]+)/)[1])")


@pytest.mark.parametrize("size", [(320, 568), (390, 844), (844, 390)])
def test_nothing_is_wider_than_the_phone(garden, size):
    garden.browser.send("Emulation.setDeviceMetricsOverride", width=size[0], height=size[1], deviceScaleFactor=2, mobile=True)
    for name in ("calendar", "harvest", "keeping", "plan"):
        garden.tap(garden.middle(f"[data-open={name}]"))
        assert garden.browser.run("document.body.dataset.page") == name
        assert garden.browser.run("document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight"), name
    for sheet in ("tools", "panel"):
        garden.tap(garden.middle(f"#sheets [data-sheet={sheet}]"))
        assert garden.browser.run("document.documentElement.scrollWidth <= innerWidth && document.getElementById('plan').getBoundingClientRect().height > 100"), sheet


def test_a_finger_moves_the_plan_then_the_bed_once_it_is_selected(garden):
    before, view = garden.run("garden.zones[0].points"), garden.browser.run(VIEW)
    garden.slide(garden.at(0, 0), to=[garden.at(2, 0)])
    assert garden.run("garden.zones[0].points") == before and garden.browser.run(VIEW) != view
    garden.tap(garden.at(0, 0))
    assert garden.run("state.selected") == "z"
    garden.slide(garden.at(0, 0), to=[garden.at(3, 0)])
    assert garden.run("garden.zones[0].points[0]") == pytest.approx([1, -1], abs=0.3)
    assert garden.run("garden.zones[0].points.length") == 4


BAR = "#chosen .{}"
PLAN = "document.getElementById('plan').getBoundingClientRect().height / innerHeight"


def test_a_tap_shows_a_small_bar_and_the_panel_folds(garden):
    """Even when a button comes right under the finger."""
    garden.browser.run("""(() => { window.clicks = 0; window.addEventListener('click', () => { window.clicks += 1; }, true); })()""")
    garden.tap(garden.at(0, 0))
    garden.wait("document.querySelector('#chosen .more')")
    assert garden.browser.run("[window.clicks, document.body.dataset.sheet]") == [0, ""] and garden.browser.run(PLAN) > 0.6
    assert "4 × 2 m" in garden.browser.run("document.querySelector('#chosen small').textContent")
    garden.tap(garden.middle(BAR.format("more")))
    assert garden.browser.run("document.body.dataset.sheet") == "panel"
    garden.tap(garden.middle(BAR.format("more")))
    assert garden.browser.run("document.body.dataset.sheet") == "" and garden.run("state.selected") == "z"
    # pulled up, then down, even from the button that removes
    (x, y) = garden.middle(BAR.format("delete"))
    garden.slide([x, y], to=[[x, y - 90]])
    assert garden.browser.run("document.body.dataset.sheet") == "panel"
    (x, y) = garden.middle(BAR.format("delete"))
    garden.slide([x, y], to=[[x, y + 60]])
    assert garden.browser.run("document.body.dataset.sheet") == "" and garden.run("garden.zones.length") == 1
    time.sleep(0.4)         # right after a slide, the browser ignores a tap
    garden.tap(garden.middle(BAR.format("done")))
    assert garden.run("state.selected") is None and garden.browser.run("getComputedStyle(document.getElementById('chosen')).display") == "none"


def test_one_tap_removes_and_one_brings_back(garden):
    garden.tap(garden.at(0, 0))
    garden.tap(garden.middle(BAR.format("delete")))
    assert garden.run("garden.zones.length") == 0 and "Supprimé : Z" in garden.browser.run("document.getElementById('message').textContent")
    garden.tap(garden.middle("#message button"))
    assert garden.run("garden.zones[0].name") == "Z" and garden.saved()["zones"]
    # once something else is done, it no longer offers to undo
    garden.tap(garden.at(0, 0))
    garden.tap(garden.middle(BAR.format("delete")))
    garden.run("all.change((garden) => { garden.name = 'A'; })")
    assert garden.browser.run("document.getElementById('message').className") == ""


def test_a_garden_is_made_with_a_few_taps(phone):
    phone.browser.press("Créer mon jardin")
    assert phone.run("[garden.outline.length, state.selected]") == [4, "outline"]
    corner = phone.run("garden.outline[2]")
    phone.slide(phone.at(*corner), to=[phone.at(corner[0] - 1, corner[1] - 2)])
    assert phone.run("garden.outline[2]") == pytest.approx([corner[0] - 1, corner[1] - 2], abs=0.2)
    phone.tap(phone.middle(BAR.format("done")))
    for kind in ("bed", "bed", "compost", "tree"):
        phone.tap(phone.middle("#sheets [data-sheet=tools]"))
        phone.tap(phone.middle(f"[data-tool={kind}]"))
        assert phone.run("Boolean(state.selected) && !state.tool") and phone.browser.run("document.body.dataset.sheet") == ""
        assert phone.browser.run("document.querySelectorAll('[data-handle=point], [data-handle=radius]').length") > 0
        phone.tap(phone.middle(BAR.format("done")))
    boxes = phone.run("garden.zones.map(({ points }) => [points[0], points[2]])")
    for index, (low, high) in enumerate(boxes):
        for other_low, other_high in boxes[:index]:
            assert high[0] <= other_low[0] or low[0] >= other_high[0] or high[1] <= other_low[1] or low[1] >= other_high[1]


def test_a_new_garden_and_back(garden):
    garden.tap(garden.middle("#menu-open"))
    garden.tap(garden.middle("#garden-new"))
    assert garden.run("[garden.outline, garden.zones.length]") == [None, 0]
    garden.tap(garden.middle("#message button"))
    assert garden.run("garden.zones.length") == 1


def test_two_taps_remove_a_point(garden):
    garden.run("all.change((garden) => { garden.zones[0].points = [[-6, -5], [6, -5], [6, 5], [-6, 5]]; })")
    garden.tap(garden.at(0, 0))
    place = garden.at(6, 5)
    for count in (1, 2):
        garden.browser.send("Input.dispatchTouchEvent", type="touchStart", touchPoints=[{"x": place[0], "y": place[1]}])
        garden.touch("End")
    garden.wait("import('/state.js').then(({ state }) => state.garden.zones[0].points.length === 3)")


def test_two_fingers_zoom_and_leave_the_garden_alone(garden):
    garden.tap(garden.at(0, 0))
    before, wide = garden.run("garden.zones[0].points"), scale(garden)
    (x, y) = garden.at(0, 0)
    garden.slide([x - 30, y], [x + 30, y], to=[[x - 90, y], [x + 90, y]])
    assert scale(garden) == pytest.approx(3 * wide, rel=0.1)
    assert garden.run("garden.zones[0].points") == before


def test_drawing_with_a_finger(phone):
    phone.tap(phone.middle("#sheets [data-sheet=tools]"))
    phone.tap(phone.middle("[data-tool=outline]"))
    phone.slide(phone.at(-6, 5), to=[phone.at(6, -5)])
    assert phone.run("garden.outline.length") == 4


def test_a_crop_is_held_then_carried_to_a_bed(garden):
    garden.tap(garden.at(0, 0))
    garden.tap(garden.middle(BAR.format("more")))
    garden.wait("document.querySelector('#crop-card .crop')")
    garden.slide(garden.middle("#crop-card .crop"), to=[garden.at(0, 0)], hold=0.4)
    assert len(garden.run("garden.zones[0].crops")) == 1
    # without holding, the list only scrolls
    garden.run("all.undo()")
    garden.wait("document.querySelector('#crop-card .crop')")
    garden.slide(garden.middle("#crop-card .crop"), to=[garden.at(0, 0)])
    assert garden.run("garden.zones[0].crops") == []


def test_a_garden_goes_through_a_file(page):
    outline(page)
    put(page, "garden.zones = [{ id: 'z', kind: 'bed', name: 'Z', crops: ['tomate'], points: [[0, 0], [2, 0], [2, 1]] }]")
    content = page.run("all.written()").replace('"tomate"', '"tomate", "inconnu"')
    page.run("all.change((garden) => { garden.zones = []; })")
    give = """(() => { const list = new DataTransfer(); list.items.add(new File([%s], 'jardin.json')); const input = document.getElementById('file');
        input.files = list.files; input.dispatchEvent(new Event('change')); })()"""
    # as it is written now, then as it was before in data/garden.json
    for text in (content, json.dumps({"revision": 12, "garden": json.loads(content)})):
        page.browser.run(give % json.dumps(text))
        page.wait("document.querySelector('.zone')")
        assert page.saved()["zones"][0]["crops"] == ["tomate"]
        page.run("all.undo()")
        assert page.run("garden.zones.length") == 0
    for wrong in ("hello", "{}", "[]", '{"heading": "x"}'):
        page.browser.run("document.getElementById('message').textContent = ''")
        page.browser.run(give % json.dumps(wrong))
        page.wait("document.getElementById('message').textContent")
        assert page.saved()["outline"] and page.run("garden.zones.length") == 0


def test_another_tab_is_followed(page):
    outline(page)
    page.browser.run("""(() => { const other = document.createElement('iframe'); other.src = 'crops.json'; document.body.append(other); })()""")
    page.wait("frames[0]?.document.readyState === 'complete' && frames[0].location.href !== 'about:blank'")
    page.browser.run("""(() => { const garden = JSON.parse(localStorage.getItem('almanax-garden')); garden.name = 'Ailleurs';
        frames[0].localStorage.setItem('almanax-garden', JSON.stringify(garden)); })()""")
    page.wait("document.getElementById('garden-name').value === 'Ailleurs'")
    assert page.run("garden.name") == "Ailleurs"


def test_what_cannot_be_read_is_kept_aside(page):
    page.browser.run("localStorage.setItem('almanax-garden', '{broken')")
    page.open()
    assert page.browser.run("localStorage.getItem('almanax-garden-illisible')") == "{broken" and page.run("garden.zones.length") == 0


@pytest.mark.parametrize("size", [(320, 568), (390, 844), (844, 390)])
def test_what_is_placed_never_covers_what_is_there(phone, size):
    phone.browser.send("Emulation.setDeviceMetricsOverride", width=size[0], height=size[1], deviceScaleFactor=2, mobile=True)
    phone.browser.press("Créer mon jardin")
    for kind in ("bed", "greenhouse", "orchard", "bed"):
        phone.tap(phone.middle("#chosen .done"))
        phone.tap(phone.middle("#sheets [data-sheet=tools]"))
        phone.tap(phone.middle(f"[data-tool={kind}]"))
        assert phone.browser.run("document.documentElement.scrollWidth <= innerWidth && document.getElementById('plan').getBoundingClientRect().height > 100")
        assert phone.browser.run("[...document.querySelectorAll('#chosen button')].every((each) => { const { left, right, bottom } = each.getBoundingClientRect(); return left >= 0 && right <= innerWidth && bottom <= innerHeight; })")
    boxes = phone.run("garden.zones.map(({ points }) => [points[0], points[2]])")
    assert len(boxes) == 4
    for index, (low, high) in enumerate(boxes):
        for other_low, other_high in boxes[:index]:
            assert high[0] <= other_low[0] + .01 or low[0] >= other_high[0] - .01 or high[1] <= other_low[1] + .01 or low[1] >= other_high[1] - .01
