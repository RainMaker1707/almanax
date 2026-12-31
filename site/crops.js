/* What can be grown: crops.json, their pictures, and how well each fits a place. */

import { ask, svg } from "./dom.js";
import { areaOf, contains, distance } from "./geo.js";
import { seasonsOf } from "./seasons.js";

export const crops = [];
const byId = new Map();
const DWARF = ":nain", AFTER = ":apres";
/** Fruit trees are crops too, but they stand on their own: `tree` is their usual [height, radius] in metres.
 * What is `ornamental` gives nothing to weigh or to keep: its `harvest` is when it is in flower. */
export const trees = () => crops.filter(({ tree }) => tree);
/** What a zone holds is a key: the id of a crop, with ":nain" behind it for its dwarf form, then ":apres" when it comes after
 * the others in the year (see seasons.js). It goes with it from bed to bed. All forms have the same `id`; `key` tells them apart. */
export const cropOf = (key) => byId.get(key);
const keyOf = (id, isDwarf, isAfter) => id + (isDwarf ? DWARF : "") + (isAfter ? AFTER : "");
export const otherForm = ({ id, isDwarf, isAfter }) => keyOf(id, !isDwarf, isAfter);
export const otherTurn = ({ id, isDwarf, isAfter }) => keyOf(id, isDwarf, !isAfter);

export async function loadCrops() {
    crops.push(...await ask("crops.json"));
    crops.sort((a, b) => a.name.localeCompare(b.name, "fr"));
    const symbols = svg("svg", { class: "symbols", "aria-hidden": "true" });
    for (const crop of crops) {
        crop.key = crop.id;
        const dwarf = crop.dwarf && { ...crop, ...crop.dwarf, key: keyOf(crop.id, true), isDwarf: true };
        for (const form of [crop, dwarf].filter(Boolean)) {
            byId.set(form.key, form);
            byId.set(form.key + AFTER, { ...form, key: form.key + AFTER, isAfter: true });
        }
        const symbol = svg("symbol", { id: `crop-${crop.id}`, viewBox: "0 0 32 32" });
        symbol.innerHTML = PICTURES[crop.icon.kind](crop.icon.main, crop.icon.second);     // from our own file only
        symbols.append(symbol);
    }
    document.body.append(symbols);
}

export const picture = (key, size = 32) => svg("svg", { width: size, height: size, "aria-hidden": "true" }, svg("use", { href: `#crop-${cropOf(key).id}` }));

/* Drawn on 32 x 32, all in the same hand: a flat shape, one light, one leaf. */

const line = (path, colour, width = 1.8) => `<path d="${path}" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linecap="round"/>`;
const shape = (path, colour, more = "") => `<path d="${path}" fill="${colour}" ${more}/>`;
const dot = (x, y, r, colour, more = "") => `<circle cx="${x}" cy="${y}" r="${r}" fill="${colour}" ${more}/>`;
const LIGHT = 'opacity="0.35"';
const tuft = (green) => shape("M16 12C15 7 11 4 7 4c1 5 4 8 9 8zM16 12c1-5 5-8 9-8-1 5-4 8-9 8zM16 12c-2-4-2-7 0-11 2 4 2 7 0 11z", green);

const PICTURES = {
    round: (main, green) => dot(16, 18.5, 10.5, main) + shape("M9 14c1-3 4-4 6-4-1 2-3 4-6 4z", "#fff", LIGHT)
        + shape("M16 10l-6-2 4-1-1-4 3 3 3-3-1 4 4 1z", green),
    cluster: (main, green) => line("M16 3v9M16 7l-6 6M16 7l6 6", green) + [[10, 15], [22, 15], [16, 17], [12, 23], [20, 23]]
        .map(([x, y]) => dot(x, y, 4.6, main) + dot(x - 1.5, y - 1.5, 1.2, "#fff", LIGHT)).join(""),
    pepper: (main, green) => shape("M7 15c0-5 5-6 9-4 4-2 9-1 9 4 0 7-4 14-6 14-1 0-2-1-3-1s-2 1-3 1c-2 0-6-7-6-14z", main)
        + shape("M10 15c0-2 2-3 3-3 0 4-1 7-1 9-1-1-2-4-2-6z", "#fff", LIGHT) + line("M16 11c0-4 1-6 4-7", green, 2.6),
    long: (main, green) => `<g transform="rotate(38 16 16)">${shape("M11 9c0-3 10-3 10 0 1 6 2 12 1 17-1 5-11 5-12 0-1-5 0-11 1-17z", main)}`
        + `${shape("M13 11c0-1 2-1 2 0v13c0 1-2 1-2 0-1-4-1-9 0-13z", "#fff", LIGHT)}${shape("M11 9c0-3 10-3 10 0l-3-1-2 3-2-3z", green)}${line("M16 7V3", green, 2.6)}</g>`,
    root: (main, green) => tuft(green) + shape("M8 15c0-4 16-4 16 0 0 6-5 9-7 16h-2C13 24 8 21 8 15z", main)
        + line("M11 17h4M18 20h3M13 23h3", "rgba(0,0,0,.18)", 1.2),
    bulb: (main, green) => line("M16 12V2M14 12C13 8 11 5 9 3M18 12c1-4 3-7 5-9", green, 2.2)
        + shape("M16 10c2 4 10 5 10 12 0 5-4 7-10 7S6 27 6 22c0-7 8-8 10-12z", main) + line("M12 16c-3 3-3 8-1 12M20 16c3 3 3 8 1 12M16 14v15", "rgba(0,0,0,.14)", 1.1),
    leaf: (main, dark) => shape("M16 30C8 30 3 24 4 17c-1-4 2-8 5-8 1-4 4-6 7-6s6 2 7 6c3 0 6 4 5 8 1 7-4 13-12 13z", main)
        + shape("M16 28c-5-1-8-5-7-10 0-4 3-7 7-8 4 1 7 4 7 8 1 5-2 9-7 10z", dark, 'opacity="0.45"') + line("M16 29V12M16 22l-5-5M16 22l5-5", "#fff", 1.3),
    cabbage: (main, dark) => dot(16, 17, 13, dark) + dot(16, 16, 9.5, main) + line("M16 25C9 21 10 12 16 8M16 25c7-4 6-13 0-17M8 16c3 1 5 3 8 9M24 16c-3 1-5 3-8 9", "#fff", 1.1),
    tree: (main, light) => shape("M13 17h6l1 12h-8z", light) + [[9, 14], [23, 14], [12, 9], [20, 9], [16, 14]].map(([x, y]) => dot(x, y, 6, main)).join("")
        + [[9, 12], [15, 8], [21, 11], [17, 15]].map(([x, y]) => dot(x, y, 1.2, "#fff", LIGHT)).join(""),
    pod: (main, dark) => shape("M4 9c2 12 10 19 24 18-3-11-12-18-24-18z", main) + line("M4 9C3 7 3 5 5 4", dark, 2.2)
        + [[11, 14], [15.5, 18], [20.5, 21.5]].map(([x, y]) => dot(x, y, 2.8, dark, 'opacity="0.6"')).join(""),
    pumpkin: (main, green) => line("M16 10c0-3 1-5 3-6", green, 3) + `<ellipse cx="9" cy="19" rx="7" ry="9" fill="${main}"/><ellipse cx="23" cy="19" rx="7" ry="9" fill="${main}"/>`
        + `<ellipse cx="16" cy="19" rx="6.5" ry="10" fill="${main}" stroke="rgba(0,0,0,.18)"/>`,
    gourd: (main, green) => line("M16 6c0-2 1-3 3-4", green, 3) + shape("M11 8c0-4 10-4 10 0 0 5 5 7 5 14 0 5-4 8-10 8S6 27 6 22c0-7 5-9 5-14z", main)
        + shape("M13 9c0-2 2-2 2 0 0 5-4 8-4 12-2-4 2-7 2-12z", "#fff", LIGHT),
    tuber: (main, dark) => shape("M5 18C4 11 10 6 17 7s12 6 10 13-9 9-14 7-7-5-8-9z", main) + [[11, 14], [18, 12], [22, 18], [15, 21]].map(([x, y]) => dot(x, y, 1.2, dark)).join(""),
    corn: (main, green) => shape("M11 13c0-7 3-11 5-11s5 4 5 11v12H11z", main) + line("M13 8h6M12 12h8M12 16h8M16 4v18", "rgba(0,0,0,.16)", 1)
        + shape("M16 30C8 29 6 21 7 13c5 3 8 9 9 17zM16 30c8-1 10-9 9-17-5 3-8 9-9 17z", green),
    stalk: (main, green) => shape("M13 13L6 2l8 6 2-7 2 7 8-6-7 11z", green) + shape("M13 12h6l1 14c0 4-8 4-8 0z", main) + line("M13 29l-1 2M16 29v2M19 29l1 2M16 14v11", "rgba(0,0,0,.2)", 1),
    berry: (main, green) => shape("M6 13c0-5 20-5 20 0 0 7-6 17-10 17S6 20 6 13z", main) + shape("M16 11L8 10l5-3-1-4 4 3 4-3-1 4 5 3z", green)
        + [[11, 16], [16, 15], [21, 16], [13, 21], [18, 21], [16, 25]].map(([x, y]) => dot(x, y, 0.9, "#f9e6a8")).join(""),
    herb: (main, dark) => line("M16 30V8M16 24l-7-6M16 24l7-6M16 16l-6-5M16 16l6-5", dark) + [[16, 6], [9, 10], [23, 10], [8, 17], [24, 17]]
        .map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="4" ry="4.6" fill="${main}"/>`).join(""),
    ramsons: (main, white) => shape("M15 30C4 26 2 14 6 5c7 5 11 14 9 25zM17 30c11-4 13-16 9-25-7 5-11 14-9 25z", main) + line("M15 28C13 20 10 13 7 8M17 28c2-8 5-15 8-20", "#fff", 0.9)
        + line("M16 30V10", "#8dbb55") + [[16, 3.5], [12.5, 6], [19.5, 6], [14, 9.5], [18, 9.5]].map(([x, y]) => dot(x, y, 2.4, white, 'stroke="#9fb08a" stroke-width=".7"')).join(""),
    wheat: (main, dark) => line("M16 31V8", dark, 1.6) + line("M16 6V1M12 8L10 2M20 8l2-6", dark, 1) + [7, 11.5, 16, 20.5].map((y) => [-1, 1]
        .map((side) => `<ellipse cx="${16 + side * 3.6}" cy="${y + 1}" rx="2.4" ry="4" fill="${main}" transform="rotate(${side * 28} ${16 + side * 3.6} ${y + 1})"/>`).join("")).join("")
        + `<ellipse cx="16" cy="5" rx="2.2" ry="3.6" fill="${main}"/>`,
    apple: (main, green) => line("M16 11c0-4 1-6 2-8", "#7d5a41", 2) + shape("M18 7c1-4 5-5 8-4 0 4-4 6-8 4z", green)
        + shape("M16 11c3-3 11-2 11 6 0 7-5 13-8 13-1 0-2-1-3-1s-2 1-3 1c-3 0-8-6-8-13 0-8 8-9 11-6z", main) + shape("M8 17c0-3 2-5 4-5-1 2-2 4-2 7z", "#fff", LIGHT),
    lemon: (main, green) => shape("M17 7c1-4 5-5 9-4 0 4-5 6-9 4z", green) + `<g transform="rotate(-35 16 18)">${shape("M3 18l3-2c3-8 17-8 20 0l3 2-3 2c-3 8-17 8-20 0z", main)}${shape("M8 16c2-4 6-5 9-5-4 1-6 3-7 6z", "#fff", LIGHT)}</g>`,
    citrus: (main, green) => dot(16, 18.5, 10.5, main) + shape("M16 9c1-4 5-6 9-5 0 4-5 6-9 5z", green) + dot(16, 10, 1.2, green)
        + [[12, 15], [19, 16], [14, 21], [20, 22], [10, 20]].map(([x, y]) => dot(x, y, 0.8, "rgba(0,0,0,.16)")).join(""),
    tulip: (main, green) => line("M16 18v12", green, 2.2) + shape("M15 30C9 28 6 23 6 17c5 2 9 7 9 13zM17 30c6-2 9-7 9-13-5 2-9 7-9 13z", green)
        + shape("M8 4c3 1 4 3 5 4 1-2 2-4 3-6 1 2 2 4 3 6 1-1 2-3 5-4 1 8-1 16-8 16S7 12 8 4z", main) + line("M13 8c-1 4 0 8 3 11M19 8c1 4 0 8-3 11", "rgba(0,0,0,.14)", 1.1),
    rose: (main, green) => line("M16 18v12M16 26l-5-3M16 23l5-3", green, 2) + dot(16, 11, 9.5, main) + line("M16 11c0-2 3-2 3 0 0 4-6 4-6 0 0-6 9-6 9 0 0 7-12 8-13 1", "rgba(0,0,0,.24)", 1.5),
    poppy: (main, middle) => line("M16 18v12M16 27l-5-3", "#5b8d4a") + dot(16, 6.5, 6, main) + dot(9.5, 12, 6, main) + dot(22.5, 12, 6, main) + dot(16, 16.5, 6, main) + dot(16, 11.5, 3.4, middle),
    cherry: (main, green) => line("M10 21C11 12 15 6 21 3C20 10 21 15 22 19", green) + shape("M21 3c-5-2-9 0-10 3 4 2 8 1 10-3z", green)
        + dot(9.5, 23, 6, main) + dot(22.5, 21, 6, main) + dot(7.5, 21, 1.5, "#fff", LIGHT) + dot(20.5, 19, 1.5, "#fff", LIGHT),
    nut: (main, green) => shape("M5 14c2-8 20-8 22 0l-3 4H8z", green) + shape("M7 15c5-3 13-3 18 0 1 7-4 13-9 15-5-2-10-8-9-15z", main) + line("M16 15v12M11 16c0 4 1 7 3 9M21 16c0 4-1 7-3 9", "rgba(0,0,0,.16)", 1.1),
    flower: (main, middle) => line("M16 18v12M16 27l-5-3", "#5b8d4a") + [0, 60, 120, 180, 240, 300]
        .map((turn) => `<ellipse cx="16" cy="6" rx="4" ry="5" fill="${main}" transform="rotate(${turn} 16 12)"/>`).join("") + dot(16, 12, 3.6, middle),
};

export const FIT = { best: "Idéal", good: "Convient", bad: "Pas assez de soleil", hot: "Trop de soleil" };

/** How a crop likes this amount of sun: "best", "good", "bad" or "hot". */
export function fit(crop, light) {
    const rank = crop.sun.indexOf(light);
    return rank === 0 ? "best" : rank > 0 ? "good" : light === "sun" ? "hot" : "bad";
}

/** The crops of a zone drawn side by side, across its longest side: where the plants are. `count` is how many fit in the part
 * of the zone that each has in its `season`: all of it when it doesn't share it. */
export function planting({ points, crops: grown }) {
    if (!grown?.length) {
        return [];
    }
    const sides = points.map((point, index) => [point, points[(index + 1) % points.length]]);
    const [from, to] = sides.reduce((best, side) => (distance(...side) > distance(...best) ? side : best));
    const length = distance(from, to) || 1;
    const along = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
    const local = points.map(([x, y]) => [x * along[0] + y * along[1], y * along[0] - x * along[1]]);
    const [[left, right], [bottom, top]] = [0, 1].map((axis) => [Math.min(...local.map((p) => p[axis])), Math.max(...local.map((p) => p[axis]))]);
    const part = (right - left) / grown.length;
    const seasons = seasonsOf(grown.map(cropOf));
    return grown.map((key, index) => {
        const crop = cropOf(key), season = seasons[index], surface = areaOf(points) * season.share;
        const [row, gap] = [crop.row / 100, crop.gap / 100];
        const count = Math.max(1, Math.floor(surface / (row * gap)));
        // Radishes stand every 4 cm: beyond some forty pictures, one stands for several plants
        const wider = Math.max(1, Math.sqrt(count / 40));
        const fitted = (room, step) => Math.max(1, Math.round(room / step));
        const [columns, rows] = [fitted(part, (part < top - bottom ? gap : row) * wider), fitted(top - bottom, (part < top - bottom ? row : gap) * wider)];
        const places = [];
        for (let column = 0; column < columns; column++) {
            for (let line_ = 0; line_ < rows; line_++) {
                const [u, v] = [left + part * index + (column + 0.5) * part / columns, bottom + (line_ + 0.5) * (top - bottom) / rows];
                const place = [u * along[0] - v * along[1], u * along[1] + v * along[0]];
                if (contains(points, place)) {
                    places.push(place);
                }
            }
        }
        return { crop, season, count, places, size: Math.max(0.16, Math.min(0.9, part / columns, (top - bottom) / rows) * 0.92) };
    });
}
