/* One crop after another in the same bed, within a year. While one is harvested, the next can already be sown: their harvest
 * and sowing overlap, but each grows alone. So each has the whole bed, where crops that grow together share it.
 *
 * Months go on after December: 13 is January of the next year. */

const LASTING = new Set(["fruit", "pod", "berry", "herb"]);     // these give all along: a shorter harvest gives less. A root is pulled once
const LEAST = 0.5;         // what is left of such a harvest when the next crop comes: with less, it is not worth it
const LATEST = 15;          // a crop that would only be ready after March would take the place of the next year

/** [10, 11, 12, 1, 2] -> [[10, 2]]: winter goes on to the next year. */
export function runs(list) {
    const has = new Set(list);
    if (has.size === 12) {
        return [[1, 12]];
    }
    return [...has].filter((month) => !has.has(month === 1 ? 12 : month - 1)).sort((a, b) => a - b).map((first) => {
        let last = first;
        while (has.has(last % 12 + 1)) {
            last = last % 12 + 1;
        }
        return [first, last];
    });
}

/** The part of a harvest that comes in each month, from January: little at first, more in the middle, little at the end. */
export function spread(months) {
    const parts = Array(12).fill(0);
    for (const [first, last] of runs(months)) {
        const length = (last - first + 12) % 12 + 1;
        for (let index = 0; index < length; index++) {
            parts[(first - 1 + index) % 12] = Math.min(index + 1, length - index);
        }
    }
    const total = parts.reduce((sum, part) => sum + part, 0);
    return parts.map((part) => part / total);
}

const monthOf = (month) => (month - 1) % 12 + 1;
const upTo = (first, last) => Array.from({ length: last - first + 1 }, (_, index) => first + index);
const straight = (list) => runs(list).map(([first, last]) => [first, last < first ? last + 12 : last]);

const gainOf = (crop, isKept) => (LASTING.has(crop.group) ? spread(crop.harvest).reduce((sum, part, index) => sum + (isKept(index + 1) ? part : 0), 0) : 1);

/** All the ways to start a crop: {method, start, harvest}. One that starts later is ready later. */
function ways(crop) {
    return ["plant", "sow"].flatMap((method) => straight(crop[method]).flatMap(([from, to]) => {
        const [first, last] = [0, 12].flatMap((year) => straight(crop.harvest).map(([a, b]) => [a + year, b + year])).filter(([a]) => a > from).sort((a, b) => a[0] - b[0])[0];
        return upTo(from, to).map((start) => ({ method, start, harvest: upTo(start + first - from, last) }));
    }));
}

/** How a crop follows `crops`, harvested from `first` to `last`, or null. It waits for the end of their harvest if it can. */
function after({ crops, first, last }, crop) {
    const isLeft = ({ start }) => start >= first && crops.every((each) => gainOf(each, (month) => month <= start) >= LEAST);
    const isInTime = ({ start, harvest }) => start <= 12 && harvest.length && harvest[0] <= LATEST;
    const late = ({ start }) => (start >= last ? start - last : 100 + last - start);
    return crop.stays ? null : ways(crop).filter((way) => isInTime(way) && isLeft(way)).sort((a, b) => late(a) - late(b) || a.harvest[0] - b.harvest[0])[0] ?? null;
}

/** Of what is sown twice a year, the first one: the next crop takes the place of the second. */
const harvestOf = (crops) => {
    const all = crops.map((crop) => straight(crop.harvest).sort((a, b) => a[0] - b[0])[0]);
    return crops.some(({ stays }) => stays) ? null : { crops, first: Math.max(...all.map(([first]) => first)), last: Math.max(...all.map(([, last]) => last)) };
};

/** What the crops of a bed do in the year, in the same order: {turn, share: the part of the bed, gain: the part of its usual
 * harvest, tasks: {indoor, sow, plant, harvest} in months, growing: months, canFollow}. Those that are asked to come after
 * the others but have no time for it grow with them. */
export function seasonsOf(crops) {
    let together = crops.filter(({ isAfter }) => !isAfter), next = [], isDone = false;
    if (!together.length) {
        together = crops.slice(0, 1);
    }
    while (!isDone) {
        isDone = true;
        next = [];
        let before = harvestOf(together);
        for (const crop of crops.filter((each) => !together.includes(each))) {
            const way = before && after(before, crop);
            if (!way) {
                together = [...together, crop];
                isDone = false;
                break;
            }
            next.push({ crop, ...way });
            before = { crops: [crop], first: way.harvest[0], last: way.harvest.at(-1) };
        }
    }
    const until = (turn) => next[turn]?.start ?? Infinity;       // the next one takes the place
    return crops.map((crop) => {
        const at = next.findIndex((each) => each.crop === crop);
        const isKept = (month) => month <= until(at + 1);
        const season = at < 0 ? { turn: 0, share: 1 / together.length, tasks: { ...crop } } : { turn: at + 1, share: 1, tasks: {
            indoor: [], sow: [], plant: [], [next[at].method]: [next[at].start] } };
        const ready = at < 0 ? straight(crop.harvest).flatMap(([first, last]) => upTo(first, last)) : next[at].harvest;
        season.tasks.harvest = [...new Set(ready.filter(isKept).map(monthOf))];
        if (at >= 0 && next[at].method === "plant" && crop.indoor.length) {
            const early = straight(crop.plant)[0][0] - straight(crop.indoor)[0][0];
            season.tasks.indoor = [monthOf(next[at].start - early + 12)];
        }
        const end = until(at + 1);
        if (at < 0 && end < Infinity) {
            // What would not be ready before the next crop is not sown. In autumn, it is for the next year
            const isDone = (method) => (month) => ways(crop).some((way) => way.method === method && way.start === month && (way.harvest.length === 0 || way.harvest[0] <= end || way.harvest[0] > 12));
            Object.assign(season.tasks, { indoor: crop.indoor.filter((month) => month < end), sow: crop.sow.filter(isDone("sow")), plant: crop.plant.filter(isDone("plant")) });
        }
        season.gain = gainOf(crop, (month) => season.tasks.harvest.includes(month));
        season.growing = growing(crop, at < 0 ? null : next[at], season.tasks.harvest).filter((month) => month < end);
        const others = crops.filter((each) => each !== crop && !each.isAfter);
        const free = others.length ? harvestOf(others) : null;
        season.canFollow = at >= 0 || Boolean(free && after(free, crop));
        return season;
    });
}

/** The months of this year when it is in the ground and not ready yet. */
function growing(crop, way, harvest) {
    if (crop.stays) {
        return upTo(1, 12).filter((month) => !harvest.includes(month));
    }
    if (way) {
        return upTo(way.start, way.harvest[0]).slice(1, -1).filter((month) => month <= 12);
    }
    const all = ["plant", "sow"].flatMap((method) => straight(crop[method]).map(([from]) => {
        const ready = straight(crop.harvest).map(([first]) => first).sort((a, b) => a - b);
        const first = ready.find((month) => month > from);
        return first ? upTo(from, first) : upTo(1, ready[0]);      // since the autumn before
    }));
    return [...new Set(all.flat())].filter((month) => month <= 12 && !harvest.includes(month)).sort((a, b) => a - b);
}
