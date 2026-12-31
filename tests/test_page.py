"""The page in a real browser: drawing, sun, crops, calendar."""
from datetime import datetime, timedelta
from math import cos, radians, tan

import pytest

from almanax.sky import BELGIUM, YEAR
from almanax.solarmap.sun import position


def outline(page, left=-8, bottom=-6, right=8, top=6):
    page.tool("outline")
    page.drag(page.at(left, top), page.at(right, bottom))
    page.wait("document.querySelector('.outline')")


def put(page, script):
    """Draw at once what is not the subject of the test."""
    page.run(f"all.change((garden) => {{ {script} }})")
    page.browser.run("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 50))))")


def test_drawing_a_garden(page):
    """The outline as a rectangle, a bed corner by corner, a hedge, a tree: then all is there after a reload."""
    outline(page)
    page.wait("document.querySelector('.shares')")
    page.tool("bed")
    for corner in ((-3, 0), (1, 0), (1, 2), (-3, 2), (-3, 0)):
        page.click(page.at(*corner))
    page.tool("hedge")
    page.drag(page.at(-8, -6), page.at(-8, 6))
    page.tool("tree")
    page.click(page.at(5, 3))
    garden = page.saved()
    assert sorted(garden["outline"]) == [pytest.approx(point, abs=0.06) for point in ([-8, -6], [-8, 6], [8, -6], [8, 6])]
    bed, (hedge, tree) = garden["zones"][0], garden["obstacles"]
    assert bed["name"] == "Planche 1" and [tuple(map(round, point)) for point in bed["points"]] == [(-3, 0), (1, 0), (1, 2), (-3, 2)]
    assert (hedge["kind"], len(hedge["points"]), tree["kind"], tree["radius"]) == ("hedge", 2, "tree", 2.5)
    page.open()
    assert page.run("garden.zones.length + garden.obstacles.length") == 3 and "Planche 1" in page.browser.run("document.getElementById('plan').textContent")


def test_things_are_dropped_moved_pulled_and_undone(page):
    outline(page)
    page.drag(page.middle("[data-tool=bed]"), page.at(0, 0))
    assert page.run("garden.zones[0].points") == [[-2, -0.6], [2, -0.6], [2, 0.6], [-2, 0.6]]
    page.drag(page.at(1.5, 0), page.at(1.5, 3))
    assert page.run("garden.zones[0].points[0]") == pytest.approx([-2, 2.4], abs=0.11)
    page.drag(page.at(2, 3.6), page.at(4, 5))
    assert page.run("garden.zones[0].points[2]") == pytest.approx([4, 5], abs=0.11)
    page.key("z", 2)
    assert page.run("garden.zones[0].points[2]") == pytest.approx([2, 3.6], abs=0.11)
    page.key("Delete")
    assert page.run("garden.zones.length") == 0
    page.key("z", 2)
    assert page.run("garden.zones.length") == 1
    page.key("y", 2)
    assert page.saved()["zones"] == []


def test_a_slip_of_the_hand_or_escape_draws_nothing(page):
    page.tool("bed")
    page.click(page.at(0, 0))
    page.click(page.at(3, 0))
    page.key("Escape")
    assert page.run("garden.zones.length") == 0 and page.run("state.tool") is None


@pytest.mark.parametrize("heading", [0, 90, 215])
def test_hours_behind_a_wall_are_those_of_trigonometry(page, heading):
    """A long wall 4 m high, 6 m south of a point. Calculated here again, without the page."""
    put(page, f"""garden.heading = {heading};
        const turn = (points) => points.map(([e, n]) => {{ const a = {heading} * Math.PI / 180; return [e * Math.cos(a) - n * Math.sin(a), e * Math.sin(a) + n * Math.cos(a)]; }});
        garden.outline = turn([[-3, -1], [3, -1], [3, 1], [-3, 1]]);
        garden.zones = [{{ id: 'z', kind: 'bed', name: 'Z', crops: [], points: turn([[-0.3, -0.3], [0.3, -0.3], [0.3, 0.3], [-0.3, 0.3]]) }}];
        garden.obstacles = [{{ id: 'w', kind: 'wall', height: 4, width: 0.4, points: turn([[-90, -6], [90, -6]]) }}]""")
    found = page.browser.run("""Promise.all([import('/state.js'), import('/sun.js')]).then(([{ state }, sun]) =>
        sun.within(state.grid, state.garden.zones[0].points, 'season').months)""")
    year = YEAR
    for month in range(1, 13):
        hours, offset = 0, timedelta(hours=2 if 4 <= month <= 10 else 1)
        for minute in range(0, 1440, 5):
            sun = position(*BELGIUM, datetime(year, month, 15) + timedelta(minutes=minute), offset)
            south = cos(radians(sun.direction - 180))       # below 0, the sun is behind the point, on the side without a wall
            if sun.is_up and tan(radians(sun.height)) > (3.8 / 5.8 * south if south > 0 else 0):
                hours += 5 / 60
        assert found[month - 1] == pytest.approx(hours, abs=0.6), f"month {month}"


SHADE = """garden.heading = 30; garden.outline = [[-8, -6], [8, -6], [8, 6], [-8, 6]];
    garden.obstacles = [{ id: 'a', kind: 'house', height: 6, points: [[-12, -14], [-12, -8], [-4, -8], [-4, -11], [0, -11], [0, -14]] },
        { id: 'b', kind: 'tree', height: 7, radius: 2.5, points: [[4, -9]] }, { id: 'c', kind: 'conifer', height: 9, radius: 2, points: [[-3, 1]] },
        { id: 'd', kind: 'hedge', height: 2, width: 0.8, points: [[8, -6], [8, 3], [5, 5]] }]"""


def test_hours_are_those_of_a_slow_and_simple_calculation(page):
    """Along each direction of the sun, every 3 cm: is something higher than the ray? With a house that isn't convex, trees and a hedge."""
    put(page, SHADE)
    wrong = page.browser.run("""Promise.all(['state', 'sun', 'geo'].map((name) => import(`/${name}.js`))).then(([{ state }, sun, geo]) => {
        const { garden, grid, months } = state, values = grid.values(4), wrong = [];
        const height = ({ kind, points, radius, width, height }, x, y) => {
            if (radius) {
                const away = Math.hypot(x - points[0][0], y - points[0][1]) / radius;
                return away >= 1 ? 0 : height * (kind === 'conifer' ? 1 - 0.85 * away : 0.5 + 0.5 * Math.sqrt(1 - away * away));
            }
            // Pieces of a hedge have square ends, longer by half its width: beside the piece, and not beyond its ends
            const isIn = ([ax, ay], [bx, by]) => { const long = Math.hypot(bx - ax, by - ay), [u, v] = [(bx - ax) / long, (by - ay) / long];
                const along = (x - ax) * u + (y - ay) * v; return Math.abs((x - ax) * v - (y - ay) * u) < width / 2 && along > -width / 2 && along < long + width / 2; };
            return (width ? points.some((end, index) => index && isIn(points[index - 1], end)) : geo.contains(points, [x, y])) ? height : 0;
        };
        for (let index = 5; index < values.length; index += 23) {
            const x = grid.box.left + (index % grid.columns + 0.5) * grid.step, y = grid.box.bottom + (Math.floor(index / grid.columns) + 0.5) * grid.step;
            if (grid.under[index]) {
                continue;
            }
            let hours = 0;
            for (const [, direction, up] of months[3].path) {
                const way = Math.round((direction - garden.heading) / 3) * 3 * Math.PI / 180, slope = Math.tan(up * Math.PI / 180);
                let light = 1;
                for (const solid of garden.obstacles) {
                    for (let away = 0; away < 35 && away * slope < solid.height; away += 0.03) {
                        if (height(solid, x + Math.sin(way) * away, y + Math.cos(way) * away) - 0.2 > away * slope) {
                            light = Math.min(light, solid.kind === 'tree' ? sun.THROUGH[3] : 0);
                            break;
                        }
                    }
                }
                hours += light / 6;
            }
            wrong.push(Math.abs(hours - values[index]));
        }
        return wrong; })""")
    # In the same directions, every 3 degrees. One position of the sun is 10 minutes: hardly any is on the other side of an edge
    assert len(wrong) > 60 and sum(wrong) / len(wrong) < 0.02 and max(wrong) < 0.35


def test_moving_things_gives_the_same_as_starting_again(page):
    put(page, SHADE)
    apart = page.browser.run("""Promise.all(['state', 'sun'].map((name) => import(`/${name}.js`))).then(([{ state }, { Sky }]) => {
        const { garden, months } = structuredClone({ garden: state.garden, months: state.months }), sky = new Sky(), worst = [];
        const check = () => { const [kept, fresh] = [sky, new Sky()].map((each) => each.follow(garden, months));
            worst.push(Math.max(...['season', 4, 12].flatMap((period) => { const again = fresh.values(period); return [...kept.values(period)].map((value, index) => Math.abs(value - again[index])); }))); };
        const move = (index, x, y) => { garden.obstacles[index].points = garden.obstacles[index].points.map((point) => [point[0] + x, point[1] + y]); check(); };
        check();
        for (const index of [0, 1, 2, 3]) { move(index, 1, 2); move(index, 0.5, 1); move(index, -3, 0.2); }
        garden.heading = 200; check(); move(3, -2, 0);
        garden.obstacles.splice(1, 1); check(); move(0, 0, 3);
        garden.outline = [[-5, -5], [5, -5], [5, 5]]; check();
        garden.obstacles = []; check();
        return worst; })""")
    assert len(apart) == 19 and max(apart) < 0.001


def test_what_makes_shade_changes_the_zones(page):
    outline(page)
    page.wait("document.querySelector('.shares')")
    share = "document.querySelector('[data-class=sun] b').textContent"
    assert page.browser.run(share) == "100 %"
    put(page, "garden.obstacles = [{ id: 'h', kind: 'house', height: 12, points: [[-9, -16], [9, -16], [9, -6], [-9, -6]] }]")
    south = int(page.browser.run(share).split()[0])
    assert south < 97
    put(page, "garden.heading = 180")       # the house is now on the north side
    assert int(page.browser.run(share).split()[0]) > south
    page.browser.press("déc")
    assert "décembre" in page.browser.run("document.getElementById('sun-card').textContent")


def test_the_compass_turns_the_garden(page):
    outline(page)
    left, top = page.middle("#dial")
    page.drag((left, top - 35), (left + 35, top))
    # North now shows to the right: the top of the plan looks west
    assert page.run("garden.heading") == 270 and "ouest, 270°" in page.browser.run("document.getElementById('heading').textContent")
    assert page.run("garden.outline[0].map(Math.round)") == [-8, 6]


def test_live_shadows(page):
    outline(page)
    put(page, "garden.obstacles = [{ id: 'h', kind: 'house', height: 8, points: [[-4, -4], [4, -4], [4, 0], [-4, 0]] }]")
    page.browser.press("Ombres en direct")
    page.wait("!document.getElementById('layer-light').hidden")
    put(page, "state.period = 12; state.minute = 760; all.emit('view')")
    dark = """(([x, y]) => { const canvas = document.getElementById('layer-light'), box = canvas.getBoundingClientRect();
        return canvas.getContext('2d').getImageData((x - box.left) / box.width * canvas.width, (y - box.top) / box.height * canvas.height, 1, 1).data[3]; })"""
    assert [page.browser.run(f"{dark}({page.at(*point)})") for point in ((0, 4), (0, -5))] == [150, 0]      # shade on the north side, sun on the south one
    put(page, "state.period = 'season'; state.minute = 810; all.emit('view')")
    page.browser.run("document.getElementById('play').click()")
    page.wait("document.getElementById('clock').textContent.startsWith('15 juin') && !document.getElementById('clock').textContent.includes('13 h 30')")
    page.browser.run("document.getElementById('play').click()")


def test_crops_are_dropped_on_beds_and_come_in_the_calendar(page):
    outline(page)
    page.drag(page.middle("[data-tool=bed]"), page.at(0, 0))
    page.browser.run("(() => { const field = document.querySelector('#crop-card input'); field.value = 'tomate'; field.dispatchEvent(new Event('input')); })()")
    page.drag(page.middle("[data-crop=tomate]"), page.at(0, 0))
    assert page.run("garden.zones[0].crops") == ["tomate"]
    page.browser.wait_for("environ 13 plants")      # 4.8 m² with 70 x 50 cm for each
    assert page.browser.run("document.querySelectorAll('.zone use').length") > 5
    page.drag(page.middle("[data-crop=tomate]"), page.at(0, 4))     # on the lawn: nothing
    assert page.run("garden.zones[0].crops") == ["tomate"]
    put(page, "garden.zones[0].crops.push('pomme-de-terre')")
    page.browser.wait_for("se gênent")
    page.browser.press("Calendrier")
    page.browser.run("document.querySelectorAll('.months button')[4].click()")
    page.browser.wait_for("Au potager en mai")
    due = "[...document.querySelectorAll('.tasks section')].map((each) => [...each.querySelectorAll('li')].map((item) => item.querySelector('span').firstChild.textContent))"
    assert page.browser.run(due) == [[], [], ["Pomme de terre", "Tomate"], []]


def test_names_are_only_text(page):
    outline(page)
    put(page, "garden.zones = [{ id: 'z', kind: 'bed', name: '<img src=x onerror=alert(1)>', crops: [], points: [[-3, 0], [3, 0], [3, 2], [-3, 2]] }]")
    page.run("all.select('z')")
    assert page.browser.run("document.querySelector('.name').value.startsWith('<img') && !document.querySelector('img[src=x]')")


def test_the_example(page):
    page.browser.press("Voir un exemple")
    page.wait("document.querySelectorAll('.zone').length === 9 && document.querySelector('.shares')")
    assert len(page.saved()["obstacles"]) == 4


def test_harvests_by_type_and_month(page):
    page.browser.press("Récoltes")
    page.browser.wait_for("Rien n'est planté")
    put(page, """garden.outline = [[-10, -10], [10, -10], [10, 10], [-10, 10]];
        garden.zones = [{ id: 'a', kind: 'bed', name: 'A', crops: ['pomme-de-terre'], points: [[0, 0], [5, 0], [5, 2], [0, 2]] },
                        { id: 'b', kind: 'bed', name: 'B', crops: ['tomate', 'poireau'], points: [[0, 4], [5, 4], [5, 6], [0, 6]] }]""")
    page.browser.wait_for("Par type et par culture")
    found = page.browser.run("""Promise.all([import('/state.js'), import('/harvest.js')]).then(([{ state }, all]) =>
        Object.fromEntries(all.harvests(state.garden, state.grid).map((each) => [each.crop.id, each])))""")
    potato, tomato, leek = found["pomme-de-terre"], found["tomate"], found["poireau"]
    assert (potato["low"], potato["high"]) == pytest.approx((20, 35)) and (tomato["surface"], tomato["low"], tomato["high"]) == pytest.approx((5, 15, 30))
    assert tomato["months"] == pytest.approx([0, 0, 0, 0, 0, 0, 3.75, 7.5, 7.5, 3.75, 0, 0])
    assert sum(leek["months"]) == pytest.approx((leek["low"] + leek["high"]) / 2) and leek["months"][11] > leek["months"][8] > 0 and leek["months"][2] > 0
    assert page.browser.run("document.querySelectorAll('.stack').length") == 12
    # The same in the shade of a tall house all around the south
    put(page, "garden.obstacles = [{ id: 'h', kind: 'house', height: 20, points: [[-30, -5], [30, -5], [30, -1], [-30, -1]] }]")
    shaded = page.browser.run("Promise.all([import('/state.js'), import('/harvest.js')]).then(([{ state }, all]) => all.harvests(state.garden, state.grid)[0].high)")
    assert shaded < 35


def test_people_fed_with_starch(page):
    """10 m² of potatoes (20 to 35 kg), 5 of wheat (1.5 to 2.5 kg, worth 4.4 times more), 5 of climbing beans (7.5 to 15 kg, worth 0.4)."""
    put(page, """garden.outline = [[-10, -10], [10, -10], [10, 10], [-10, 10]];
        garden.zones = [{ id: 'a', kind: 'bed', name: 'A', crops: ['pomme-de-terre'], points: [[0, 0], [5, 0], [5, 2], [0, 2]] },
                        { id: 'b', kind: 'bed', name: 'B', crops: ['ble-tendre', 'haricot'], points: [[0, 4], [5, 4], [5, 6], [0, 6]] },
                        { id: 'c', kind: 'bed', name: 'C', crops: ['tournesol', 'tomate'], points: [[0, 7], [5, 7], [5, 9], [0, 9]] }]""")
    found = page.browser.run("""Promise.all([import('/state.js'), import('/harvest.js')]).then(([{ state }, all]) => all.starchy(all.harvests(state.garden, state.grid)))""")
    assert (found["low"], found["high"]) == pytest.approx(((20 + 1.5 * 4.4 + 7.5 * 0.4) / 110, (35 + 2.5 * 4.4 + 15 * 0.4) / 110))
    assert [each["crop"]["id"] for each in found["list"]] == ["pomme-de-terre", "ble-tendre", "haricot"]
    page.browser.press("Récoltes")
    page.browser.wait_for("0,3 à 0,5 personnes")
    both = "[...document.querySelectorAll('#starch li')].filter((each) => each.textContent.includes('aussi comme légume')).length"
    assert page.browser.run(both) == 1
    put(page, "garden.zones = garden.zones.slice(2)")
    assert page.browser.run("document.getElementById('starch') === null && !document.getElementById('harvest').textContent.includes('false')")


def test_keeping_what_was_harvested(page):
    page.browser.press("Conservation")
    page.browser.wait_for("botulisme")
    assert page.browser.run("document.querySelectorAll('[data-keep]').length") == page.browser.run("import('/crops.js').then(({ crops }) => crops.filter((crop) => !crop.ornamental).length)")
    put(page, """garden.zones = [{ id: 'a', kind: 'bed', name: 'A', crops: ['pomme-de-terre', 'poireau'], points: [[0, 0], [5, 0], [5, 2], [0, 2]] }]""")
    page.browser.wait_for("Au potager, en place")
    assert page.browser.run("[...document.querySelectorAll('[data-keep]')].map((each) => each.dataset.keep)") == ["poireau", "pomme-de-terre"]
    potato = page.browser.run("document.querySelector('[data-keep=pomme-de-terre]').textContent")
    assert "10 à 18 kg attendus" in potato and "4 à 8 mois" in potato and "au moins jusqu'en janvier" in potato     # dug until September
    page.browser.run("document.querySelectorAll('#keeping .switch button')[1].click()")
    assert page.browser.run("document.querySelectorAll('[data-keep]').length") > 40


ROTATION = """import('/rotation.js').then((r) => import('/state.js').then(({ state }) =>
    [0, 1, 2].map((year) => Object.fromEntries(state.garden.zones.map((zone) => [zone.id, r.cropsOf(zone, year)])))))"""


def beds(page, *crops):
    zones = ", ".join(f"{{ id: 'z{i}', kind: 'bed', name: 'Planche {i}', crops: {list(each)}, points: [[-9, {3 * i}], [-4, {3 * i}], [-4, {3 * i + 1}], [-9, {3 * i + 1}]] }}" for i, each in enumerate(crops))
    put(page, f"garden.outline = [[-10, -2], [10, -2], [10, 20], [-10, 20]]; garden.first = 2027; garden.zones = [{zones}]")


def test_rotation_moves_families_and_leaves_what_lives_for_years(page):
    beds(page, ["tomate"], ["asperge"], ["carotte", "fraise"], ["haricot"], ["oignon"])
    years = page.browser.run(ROTATION)
    assert all(year["z1"][0] == "asperge" and year["z2"][0 if index else 1] == "fraise" for index, year in enumerate(years))
    for crop in ("tomate", "carotte", "haricot", "oignon"):
        places = [zone for year in years for zone, grown in year.items() if crop in grown]
        assert len(places) == 3 == len(set(places)), f"{crop} is each year in another bed"
    assert all(year["z1"] == ["asperge"] for year in years), "a bed that is full for years takes nothing else"
    assert page.run("garden.years") == {} and page.browser.run("document.querySelectorAll('.soon').length") == 0
    assert "Trop" not in page.browser.run("document.getElementById('turn-card').textContent")


def test_a_year_changed_by_hand_is_kept_until_proposed_again(page):
    beds(page, ["tomate"], ["carotte"], ["haricot"], ["oignon"])
    proposed = page.browser.run(ROTATION)
    page.browser.press("2028")
    page.browser.wait_for("2028 : rotation proposée")
    page.run("all.select('z0')")
    page.browser.run("(() => { const field = document.querySelector('#crop-card input'); field.value = 'aubergine'; field.dispatchEvent(new Event('input')); document.querySelector('[data-crop=aubergine]').click(); })()")
    page.browser.press("Planter dans Planche 0")
    page.browser.wait_for("Solanacées : déjà ici l'année d'avant")
    now = page.browser.run(ROTATION)
    assert now[0] == proposed[0] and now[1] == {**proposed[1], "z0": [*proposed[1]["z0"], "aubergine"]}
    assert page.saved()["years"]["1"] == now[1]
    page.open()
    assert page.browser.run(ROTATION)[1] == now[1]
    page.browser.press("Reproposer 2028")
    assert page.browser.run(ROTATION) == proposed


def test_the_rotation_is_a_menu(page):
    beds(page, ["tomate"], ["carotte"])
    is_open = "!document.getElementById('turn-card').hidden"
    assert not page.browser.run(is_open)
    page.click(page.middle("#turn-open"))
    page.browser.press("2028")
    assert page.browser.run(is_open)
    page.key("Escape")
    assert not page.browser.run(is_open)
    page.click(page.middle("#turn-open"))
    page.click(page.at(5, 5))
    assert not page.browser.run(is_open)


def test_exchanging_two_beds_by_dragging(page):
    beds(page, ["tomate"], ["carotte", "fraise"], ["haricot"])
    page.click(page.middle("#turn-open"))
    page.drag(page.middle("[data-zone=z0][data-year='0']"), page.middle("[data-zone=z1][data-year='0']"))
    assert page.run("garden.zones.map(({ crops }) => crops)") == [["carotte"], ["fraise", "tomate"], ["haricot"]]
    before = page.browser.run(ROTATION)[2]
    page.drag(page.middle("[data-zone=z0][data-year='2']"), page.middle("[data-zone=z2][data-year='2']"))
    after = page.browser.run(ROTATION)[2]
    assert (after["z0"], after["z2"]) == (before["z2"], before["z0"])
    page.drag(page.middle("[data-zone=z0][data-year='1']"), page.middle("[data-zone=z2][data-year='2']"))
    assert page.browser.run(ROTATION)[2] == after, "another year: nothing"


def test_the_year_goes_through_all_the_pages(page):
    beds(page, ["tomate"], ["carotte"], ["haricot"])
    page.browser.press("2029")
    page.browser.press("Calendrier")
    page.browser.wait_for("2029")
    page.browser.press("Récoltes")
    page.browser.wait_for("Récoltes estimées en 2029")


def test_a_family_in_too_many_beds_is_told(page):
    beds(page, ["ail"], ["oignon"], ["poireau"], ["tomate"], ["carotte"], ["haricot"])
    page.click(page.middle("#turn-open"))
    page.browser.wait_for("Alliacées sur 3 planches")


def test_a_crop_on_a_bed_can_be_dwarf(page):
    """The choice changes the plants and the harvest, goes with the crop in the rotation, and is one crop everywhere else."""
    beds(page, ["haricot-beurre", "courgette"], ["ail"], ["carotte"], ["haricot"])
    page.run("all.select('z0')")
    switches = "[...document.querySelectorAll('.planted [role=switch]')]"
    assert page.browser.run(f"{switches}.map((each) => each.ariaChecked)") == ["false"], "a courgette has no switch"
    page.browser.wait_for("à rames, environ 23 plants")     # 2.5 m² with 70 x 15 cm for each
    page.browser.run(f"{switches}[0].click()")
    page.browser.wait_for("variété naine, environ 69 plants")
    assert page.saved()["zones"][0]["crops"] == ["haricot-beurre:nain", "courgette"]
    years = page.browser.run(ROTATION)
    assert all(sum("haricot-beurre:nain" in grown for grown in year.values()) == 1 for year in years)
    page.open()
    page.browser.press("Calendrier")
    page.browser.wait_for("Haricot beurre")
    page.browser.press("Récoltes")
    page.browser.wait_for("Haricot beurre")
    page.browser.press("Conservation")
    page.browser.wait_for("Haricot beurre")
    page.browser.press("Plan")
    page.run("all.select('z0')")
    put(page, "garden.zones[0].crops.push('oignon')")
    page.browser.wait_for("se gênent")
    page.browser.run(f"{switches}[0].click()")
    assert page.run("garden.zones[0].crops[0]") == "haricot-beurre"
    page.browser.run("document.querySelector('.planted [aria-label^=Retirer]').click()")
    assert page.run("garden.zones[0].crops") == ["courgette", "oignon"]


def test_the_sun_goes_through_chicken_wire(page):
    """Hours are the same with it as with nothing. A fence that is there becomes one with its switch."""
    put(page, """garden.outline = [[-6, -5], [6, -5], [6, 5], [-6, 5]]; garden.heading = 0; garden.obstacles = [];""")
    hours = "Math.round(state.grid.values('season').reduce((sum, each) => sum + each, 0))"
    free = page.run(hours)
    put(page, "garden.obstacles = [{ id: 'f', kind: 'fence', height: 3, width: 0.1, points: [[-6, -2], [6, -2]] }]")
    assert page.run(hours) < free - 100
    page.run("all.select('f')")
    page.click(page.middle("#shape-card [role=switch]"))
    page.wait(f"import('/state.js').then(({{ state }}) => {hours} === {free})")
    assert page.saved()["obstacles"][0]["kind"] == "mesh"
    page.open()
    assert page.run("garden.obstacles[0].kind") == "mesh" and page.run("state.solids.length") == 0
    page.key("Escape")
    page.tool("mesh")
    page.drag(page.at(-5, 3), page.at(5, 3))
    assert page.run("garden.obstacles.map(({ kind, height }) => [kind, height])") == [["mesh", 3], ["mesh", 1.2]]


def test_a_fruit_tree_makes_shade_and_gives_fruit(page):
    outline(page)
    page.tool("fruitier")
    page.click(page.at(0, 0))
    assert page.run("garden.obstacles.map(({ kind, crop, height, radius }) => [kind, crop, height, radius])") == [["fruitier", "pommier", 4, 2]]
    assert page.run("state.solids.length") == 1
    page.click(page.middle("[data-tree=noyer]"))
    assert page.saved()["obstacles"][0] | {"id": 0, "points": 0} == {"id": 0, "points": 0, "kind": "fruitier", "crop": "noyer", "height": 12, "radius": 5}
    page.click(page.middle("[data-tree='']"))
    assert page.run("[garden.obstacles[0].kind, garden.obstacles[0].crop ?? null, garden.obstacles[0].radius]") == ["tree", None, 5]
    # a tree that is already there keeps its size
    page.click(page.middle("[data-tree=pommier]"))
    assert page.run("[garden.obstacles[0].kind, garden.obstacles[0].radius]") == ["fruitier", 5]
    page.open()
    assert page.run("garden.obstacles[0].crop") == "pommier"
    total = page.browser.run("Promise.all([import('/harvest.js'), import('/state.js')]).then(([h, { state }]) => h.harvests(state.garden, null).map(({ low, months }) => [low, months.map((each) => each > 0)]))")
    assert total[0][0] == pytest.approx(25 * 3.14159 * 2.5, rel=0.01) and [index + 1 for index, has in enumerate(total[0][1]) if has] == [8, 9, 10]
    page.browser.press("Récoltes")
    page.browser.wait_for("Pommier")
    page.browser.press("Conservation")
    page.browser.wait_for("Pommier")
    page.browser.press("Calendrier")
    page.browser.press("septembre")
    page.browser.wait_for("1 arbre")
    # it is not something to plant in a bed
    assert page.browser.run("[document.querySelectorAll('[data-crop=tomate]').length, document.querySelectorAll('[data-crop=pommier]').length]") == [1, 0]


def test_a_fruit_tree_says_which_sun_it_wants_and_has(page):
    put(page, """garden.outline = [[-15, -10], [15, -10], [15, 10], [-15, 10]]; garden.heading = 0;
        const tree = (id, x, crop) => ({ id, kind: 'fruitier', crop, height: 4, radius: 1.5, points: [[x, 0]] });
        garden.obstacles = [tree('a', 10, 'cerisier'), tree('b', -10, 'cerisier'), ...[[-15, -8, -5, -2], [-15, -8, -12, 6], [-8, -8, -5, 6]].map(([a, b, c, d], i) => ({ id: 'h' + i, kind: 'house', height: 15, points: [[a, b], [c, b], [c, d], [a, d]] }))]""")
    page.wait("import('/state.js').then(({ state }) => state.grid)")
    sun = page.browser.run("Promise.all([import('/shade.js'), import('/state.js')]).then(([s, { state }]) => state.garden.obstacles.slice(0, 2).map(s.crownLight))")
    assert sun[0] > 6 > 3 > sun[1], "its own leaves are not counted, the houses around the other are"
    page.run("all.select('a')")
    text = "document.querySelector('.place').innerText"
    assert "ensoleillé (6 h et plus)" in page.browser.run(text) and "Idéal" in page.browser.run(text)
    page.run("all.select('b')")
    assert "Pas assez de soleil" in page.browser.run(text)
    low = page.browser.run("Promise.all([import('/harvest.js'), import('/state.js')]).then(([h, { state }]) => state.garden.obstacles.slice(0, 2).map((tree) => h.harvests({ zones: [], obstacles: [tree] }, state.grid)[0].low))")
    assert low[1] == pytest.approx(low[0] / 2)


def test_flowers_bloom_and_are_not_weighed(page):
    beds(page, ["tulipe", "rosier", "coquelicot"], ["ail"])
    assert page.browser.run("Promise.all([import('/harvest.js'), import('/state.js')]).then(([h, { state }]) => h.harvests(state.garden, null).map(({ crop }) => crop.id))") == ["ail"]
    page.browser.press("Calendrier")
    page.browser.press("avril")
    page.browser.wait_for("en fleur, Planche 0")
    page.browser.press("Récoltes")
    page.browser.press("Conservation")
    page.browser.press("Toutes")
    assert "Tulipe" not in page.browser.run("document.getElementById('keeping').innerText")
