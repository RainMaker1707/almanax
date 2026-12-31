/* Three years in the same beds. The first is what was planted. The next ones are proposed: what a bed grew goes to another
 * one, so that a family doesn't come back too soon. What lives for years stays where it is.
 *
 * garden.first is the first year, zone.crops what it grows. garden.years = {1: {id of zone: crops}, 2: ...} has the next
 * years that were changed by hand; those that aren't there are proposed. */

import { cropOf, fit } from "./crops.js";
import { areaOf, boxOf } from "./geo.js";
import { emit, on, state } from "./state.js";
import { classOf, within } from "./sun.js";

export const YEARS = [0, 1, 2];
const TURNING = ["bed", "greenhouse"];      // each kind turns on its own: what needs a greenhouse stays in one
/** Families with diseases and pests that wait in the ground. */
const STRICT = new Set(["Solanacées", "Alliacées", "Brassicacées", "Cucurbitacées", "Apiacées", "Légumineuses"]);
const HUNGRY = new Set(["Solanacées", "Cucurbitacées", "Brassicacées"]);
const NEAR = 1.5;           // metres between two beds that are neighbours

let known = null;           // the crops of each year, until something changes
on("garden sun", () => { known = null; });

export const yearOf = (index = state.year) => state.garden.first + index;
export const isByHand = (index = state.year) => index > 0 && Boolean(state.garden.years[index]);
export const stays = (id) => Boolean(cropOf(id).stays);
const turning = (id) => !stays(id);
/** A bed that only has what lives for years is full: nothing comes in it. */
const turningBeds = (kind) => state.garden.zones.filter((zone) => zone.kind === kind && !(zone.crops.length && zone.crops.every(stays)));

export function setYear(index) {
    state.year = index;
    emit("year");
}

/** What a zone grows in a year. */
export function cropsOf(zone, index = state.year) {
    if (index === 0) {
        return zone.crops;
    }
    known ??= plan();
    return known[index].get(zone.id) ?? [];
}

/** The zones as they are in the year that is shown. */
export const zonesNow = () => state.garden.zones.map((zone) => ({ ...zone, crops: cropsOf(zone) }));

/** Change a zone in the year that is shown. A proposed year is kept whole from its first change. */
export function setCrops(zone, crops, index = state.year) {
    if (index === 0) {
        zone.crops = crops;
        return;
    }
    const { garden } = state;
    garden.years[index] ??= Object.fromEntries(garden.zones.map((each) => [each.id, [...cropsOf(each, index)]]));
    garden.years[index][zone.id] = crops;
}

/** Exchange what turns between two beds. What stays doesn't move. */
export function exchange(a, b, index) {
    const [ofA, ofB] = [cropsOf(a, index), cropsOf(b, index)];
    const join = (own, other) => [...new Set([...own.filter(stays), ...other.filter(turning)])];
    setCrops(a, join(ofA, ofB), index);
    setCrops(b, join(ofB, ofA), index);
}

export function proposeAgain(index = state.year) {
    delete state.garden.years[index];
}

const familiesOf = (crops) => new Set(crops.filter(turning).map((id) => cropOf(id).family));

/** The families that come back too soon in a zone: [{family, years}] since the last time. */
export function tooSoon(zone, index = state.year) {
    if (!TURNING.includes(zone.kind)) {
        return [];
    }
    return [...familiesOf(cropsOf(zone, index))].filter((family) => STRICT.has(family)).flatMap((family) => {
        for (let before = index - 1; before >= 0; before--) {
            if (familiesOf(cropsOf(zone, before)).has(family)) {
                return [{ family, years: index - before }];
            }
        }
        return [];
    });
}

/** Families that are in too many beds for three years without coming back: [{family, beds, most}]. */
export function crowded() {
    return TURNING.flatMap((kind) => {
        const beds = turningBeds(kind);
        const most = Math.floor(beds.length / YEARS.length);
        return [...STRICT].map((family) => ({ family, most, beds: beds.filter((zone) => familiesOf(zone.crops).has(family)).length })).filter(({ beds: used }) => beds.length > 1 && used > most);
    });
}

/* The proposal */

function plan() {
    const { garden, grid } = state;
    const years = [new Map(garden.zones.map((zone) => [zone.id, zone.crops]))];
    const pools = TURNING.map((kind) => turningBeds(kind)).filter((beds) => beds.length)
        .map((beds) => ({ beds, ...ground(beds, grid), lots: beds.map(({ crops }) => crops.filter(turning)) }));
    for (const index of YEARS.slice(1)) {
        const before = years[index - 1];
        if (garden.years[index]) {
            years.push(new Map(garden.zones.map(({ id }) => [id, garden.years[index][id] ?? []])));
            continue;
        }
        const now = new Map(garden.zones.map(({ id }) => [id, before.get(id)]));
        for (const pool of pools) {
            const staying = pool.beds.map(({ id }) => before.get(id).filter(stays));
            place(pool, years, staying).forEach((lot, bed) => now.set(pool.beds[bed].id, [...new Set([...staying[bed], ...pool.lots[lot]])]));
        }
        years.push(now);
    }
    return years;
}

/** What the beds are: their sun, their surface, and which ones are neighbours. */
function ground(beds, grid) {
    const boxes = beds.map(({ points }) => boxOf(points));
    const away = (a, b) => Math.hypot(Math.max(0, a.left - b.right, b.left - a.right), Math.max(0, a.bottom - b.top, b.bottom - a.top));
    return {
        light: beds.map(({ points }) => { const sun = grid && within(grid, points, "season"); return sun && classOf(sun.hours); }),
        size: beds.map(({ points }) => areaOf(points)),
        near: boxes.map((a, i) => boxes.map((b, j) => (i !== j && away(a, b) < NEAR ? 1 : 0))),
    };
}

const areFoes = (a, b) => a.map(cropOf).some((one) => b.map(cropOf).some((other) => one.foes.includes(other.id) || other.foes.includes(one.id)));

/** Which lot goes to each bed. Starts from simple shifts, then exchanges two beds as long as it gets better. */
function place({ beds, lots, light, size, near }, years, staying) {
    const count = beds.length;
    const cost = lots.map((lot, from) => beds.map((bed, to) => {
        let sum = Math.abs(Math.log(size[from] / size[to]));
        const families = familiesOf(lot);
        years.toReversed().forEach((grown, index) => {
            const before = familiesOf(grown.get(bed.id));
            for (const family of families) {
                if (before.has(family)) {
                    sum += (STRICT.has(family) ? 12 : 2) / (index + 1);
                } else if (index === 0 && HUNGRY.has(family) && before.has("Légumineuses")) {
                    sum -= 0.7;     // peas and beans leave food for them
                }
            }
        });
        for (const id of lot) {
            sum += light[to] ? { best: 0, good: 0.5, hot: 1, bad: 5 }[fit(cropOf(id), light[to])] / lot.length : 0;
        }
        return sum + (areFoes(lot, staying[to]) ? 3 : 0);
    }));
    const foes = lots.map((a) => lots.map((b) => (a !== b && areFoes(a, b) ? 1.5 : 0)));
    const around = (lot, bed, order, but) => order.reduce((sum, other, at) => sum + (at !== bed && at !== but ? near[bed][at] * foes[lot][other] : 0), 0);
    let [best, least] = [null, Infinity];
    for (let shift = 1; shift <= Math.min(count, 6); shift++) {
        const order = beds.map((_, bed) => (bed + shift) % count);
        for (let isBetter = true; isBetter;) {
            isBetter = false;
            for (let a = 0; a < count; a++) {
                for (let b = a + 1; b < count; b++) {
                    const [x, y] = [order[a], order[b]];
                    const gain = cost[x][a] + cost[y][b] - cost[y][a] - cost[x][b] + around(x, a, order, b) + around(y, b, order, a) - around(y, a, order, b) - around(x, b, order, a);
                    if (gain > 1e-9) {
                        [order[a], order[b], isBetter] = [y, x, true];
                    }
                }
            }
        }
        const total = order.reduce((sum, lot, bed) => sum + cost[lot][bed] + around(lot, bed, order, -1) / 2, 0);
        if (total < least - 1e-9) {
            [best, least] = [order, total];
        }
    }
    return best;
}
