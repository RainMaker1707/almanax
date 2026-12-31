"""One crop after another in the same bed."""
import json

import pytest

from test_page import beds, put


def seasons(page, *keys):
    return page.browser.run(f"""Promise.all([import('/seasons.js'), import('/crops.js')]).then(([s, c]) =>
        s.seasonsOf({json.dumps(keys)}.map(c.cropOf)).map((each) => ({{ turn: each.turn, share: each.share, gain: each.gain, growing: each.growing, canFollow: each.canFollow,
            start: [...each.tasks.sow, ...each.tasks.plant], indoor: each.tasks.indoor, harvest: each.tasks.harvest }})))""")


def test_what_follows_is_sown_while_the_first_is_harvested(page):
    pea, bean = seasons(page, "pois", "haricot:apres")
    assert (pea["turn"], pea["share"], pea["harvest"]) == (0, 1, [6, 7])
    assert (bean["turn"], bean["share"], bean["start"], bean["harvest"]) == (1, 1, [7], [9, 10])
    assert pea["gain"] == 1 and 0.3 < bean["gain"] < 0.7
    # three in a year, and a leek that goes on in winter
    radish, lettuce, lamb = seasons(page, "radis", "laitue:apres", "mache:apres")
    assert [each["turn"] for each in (radish, lettuce, lamb)] == [0, 1, 2] and radish["harvest"][-1] <= lettuce["start"][0]
    assert seasons(page, "ail", "poireau:apres")[1]["harvest"][-1] == 3


def test_what_has_no_time_shares_the_bed(page):
    """Tomatoes don't come after pumpkins, and nothing comes after what lives for years."""
    for keys in (("potiron", "tomate:apres"), ("rhubarbe", "laitue:apres"), ("tomate", "ail:apres"), ("tomate-cerise", "haricot:apres"), ("tomate:apres", "potiron:apres")):
        assert [(each["turn"], each["share"]) for each in seasons(page, *keys)] == [(0, 0.5)] * 2, keys
    assert not seasons(page, "potiron", "tomate")[1]["canFollow"] and seasons(page, "pois", "haricot")[1]["canFollow"]


def test_no_pair_grows_at_the_same_time(page):
    """All of them: each grows alone, starts after the first harvest of the other and is harvested after it started."""
    wrong = page.browser.run("""Promise.all([import('/seasons.js'), import('/crops.js')]).then(([s, { crops, cropOf }]) => crops.flatMap((a) => crops.filter((b) => b !== a).map((b) => {
        const [first, next] = s.seasonsOf([a, cropOf(b.id + ':apres')]);
        if (!next.turn) { return next.share === 0.5 && Math.min(first.gain, next.gain) > 0.9999 ? null : [a.id, b.id, 'share']; }
        const start = [...next.tasks.sow, ...next.tasks.plant];
        const isGood = start.length === 1 && b[next.tasks.sow.length ? 'sow' : 'plant'].includes(start[0]) && first.tasks.harvest.length && next.tasks.harvest.length
            && next.tasks.harvest.every((month) => b.harvest.includes(month)) && first.gain > 0 && next.gain > 0 && next.gain <= 1.0001
            && !first.growing.some((month) => next.growing.includes(month)) && !first.growing.includes(start[0]);
        return isGood ? null : [a.id, b.id, first.growing, start, next.growing];
    })).filter(Boolean))""")
    assert wrong == []


def test_the_switch_gives_the_whole_bed(page):
    beds(page, ["pois", "haricot"])
    page.run("all.select('z0')")
    total = "import('/harvest.js').then((h) => Object.fromEntries(h.harvests({ zones: garden.zones }, null).map((each) => [each.crop.id, [each.surface, each.low, each.high, each.months]])))"
    shared = page.run(total)
    page.click(page.middle("[role=switch][aria-label='Haricot : après les autres']"))
    assert page.saved()["zones"][0]["crops"] == ["pois", "haricot:apres"]
    alone = page.run(total)
    assert alone["pois"][0] == pytest.approx(2 * shared["pois"][0]) and alone["pois"][2] == pytest.approx(2 * shared["pois"][2])
    for _, low, high, months in alone.values():
        assert sum(months) == pytest.approx((low + high) / 2)
    page.browser.wait_for("semis juillet, récolte septembre à octobre")
    assert page.browser.run("document.querySelectorAll('.band .line[role=img]').length") == 2
    # it stays so after a reload, in the next years, and with the dwarf form
    page.open()
    page.run("all.select('z0')")
    page.wait("document.querySelector('#shape-card .badge')")
    page.click(page.middle("[role=switch][aria-label='Haricot : variété naine']"))
    assert page.saved()["zones"][0]["crops"] == ["pois", "haricot:nain:apres"]
    page.click(page.middle("[role=switch][aria-label='Haricot : après les autres']"))
    assert page.saved()["zones"][0]["crops"] == ["pois", "haricot:nain"]


def test_the_calendar_has_its_dates(page):
    beds(page, ["pois", "haricot:apres"])
    page.browser.press("Calendrier")
    due = """(() => { [...document.querySelectorAll('.months button')].find((each) => each.textContent === '%s').click();
        return [...document.querySelectorAll('.tasks section')].map((each) => [...each.querySelectorAll('li')].map((li) => li.textContent)); })()"""
    assert page.browser.run(due % "mai")[1] == ["Petit poisPlanche 0"]
    assert page.browser.run(due % "juillet") == [[], ["HaricotPlanche 0"], [], ["Petit poisPlanche 0"]]


def test_the_band_shows_one_after_the_other(page):
    beds(page, ["ail", "poireau:apres"])
    page.run("all.select('z0')")
    page.wait("document.querySelector('.band')")
    labels = page.browser.run("[...document.querySelectorAll('.band .line[role=img]')].map((each) => each.getAttribute('aria-label'))")
    assert labels == ["Ail : planter janvier à mars, récolter juin à juillet", "Poireau : planter juillet, récolter novembre à décembre"]
