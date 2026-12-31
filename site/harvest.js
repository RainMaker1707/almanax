/* How much the garden may give, by type and by month. From the surface of each crop, its usual yield and its sun. */

import { cropOf, fit, picture, planting } from "./crops.js";
import { el, MONTHS, number } from "./dom.js";
import { areaOf } from "./geo.js";
import { yearOf, zonesNow } from "./rotation.js";
import { spread } from "./seasons.js";
import { crownLight } from "./shade.js";
import { on, state } from "./state.js";
import { classOf, within } from "./sun.js";

export const TYPES = {
    fruit: "Légumes-fruits", squash: "Courges", potato: "Pommes de terre", root: "Racines et bulbes",
    leaf: "Feuilles, choux et tiges", pod: "Pois, fèves, haricots", berry: "Fruits", herb: "Aromatiques et fleurs", grain: "Céréales et graines",
};
const SUN = { best: 1, good: 0.8, hot: 0.7, bad: 0.5 };     // the part of the yield that a place gives. An estimate
const NEEDED = 110;         // kg of vegetables for a person in a year: 300 g a day
const VEGETABLES = ["fruit", "squash", "root", "leaf", "pod"];
/* Starchy food is counted in kg of potatoes: `starch` in crops.json is what 1 kg of a harvest is worth, by its energy. Dry
 * grain is worth four times its weight. A crop can count here and as a vegetable, as beans do. */
const STARCH_NEEDED = 110;  // kg of potatoes for a person in a year: 300 g a day, one meal without the bread
const SHORT = MONTHS.map((name) => name.slice(0, name.startsWith("jui") ? 4 : 3));

/** [{crop, surface, low, high, months}] in kg, one for each crop of the garden. `months` are between low and high.
 * A fruit tree gives by the surface of its crown. Its sun is the one of its crown, not of the ground. */
export function harvests({ zones, obstacles = [] }, grid) {
    const found = new Map();
    for (const zone of zones) {
        const sun = grid && within(grid, zone.points, "season");
        for (const { crop, season } of planting(zone).filter((each) => !each.crop.ornamental)) {
            const each = found.get(crop.id) ?? { crop: cropOf(crop.id), surface: 0, low: 0, high: 0, months: Array(12).fill(0) };
            const surface = areaOf(zone.points) * season.share;
            const part = (sun ? SUN[fit(crop, classOf(sun.hours))] : 1) * season.gain;
            each.surface += surface;
            each.low += surface * part * crop.yield[0];
            each.high += surface * part * crop.yield[1];
            spread(season.tasks.harvest).forEach((share, month) => { each.months[month] += share * surface * part * (crop.yield[0] + crop.yield[1]) / 2; });
            found.set(crop.id, each);
        }
    }
    for (const tree of obstacles.filter(({ crop }) => crop)) {
        const { crop: id, radius } = tree;
        const crop = cropOf(id), surface = Math.PI * radius * radius;
        const [low, high] = crop.yield.map((value) => value * (grid ? SUN[fit(crop, classOf(crownLight(tree)))] : 1));
        const each = found.get(id) ?? { crop, surface: 0, low: 0, high: 0, months: Array(12).fill(0) };
        each.surface += surface;
        each.low += surface * low;
        each.high += surface * high;
        spread(crop.harvest).forEach((share, month) => { each.months[month] += share * surface * (low + high) / 2; });
        found.set(id, each);
    }
    return [...found.values()];
}

/** For how many people there is starchy food for a year: {low, high, list}, what gives most first. */
export function starchy(all) {
    const list = all.filter(({ crop }) => crop.starch).map(({ crop, low, high }) => ({ crop, low: low * crop.starch / STARCH_NEEDED, high: high * crop.starch / STARCH_NEEDED }))
        .sort((a, b) => b.high - a.high);
    return { list, low: sum(list.map(({ low }) => low)), high: sum(list.map(({ high }) => high)) };
}

let host;

export function start(element) {
    host = element;
    on("garden page sun year", () => document.body.dataset.page === "harvest" && draw());
}

const sum = (values) => values.reduce((total, value) => total + value, 0);
const byMonth = (list) => MONTHS.map((_, month) => sum(list.map(({ months }) => months[month])));
const kilos = (value) => (value < 0.05 ? "" : number(value, value < 10 ? 1 : 0));
const whole = (value) => (value > 0 && value < 0.5 ? "< 1" : number(value, 0));
export const range = (list) => `${number(sum(list.map(({ low }) => low)), 0)} à ${number(sum(list.map(({ high }) => high)), 0)} kg`;

function draw() {
    const all = harvests({ zones: zonesNow(), obstacles: state.garden.obstacles }, state.grid);
    if (!all.length) {
        return host.replaceChildren(el("h1", null, `Récoltes estimées en ${yearOf()}`), el("p", { class: "card note" }, "Rien n'est planté pour l'instant. Ajoutez des cultures à vos planches, dans le plan."));
    }
    const types = Object.entries(TYPES).map(([type, label]) => ({ type, label, list: all.filter(({ crop }) => crop.group === type) })).filter(({ list }) => list.length)
        .map((each) => ({ ...each, months: byMonth(each.list) }));
    const totals = byMonth(all);
    const vegetables = all.filter(({ crop }) => VEGETABLES.includes(crop.group));
    const fed = (name) => number(sum(vegetables.map((each) => each[name])) / NEEDED, 1);
    const starch = starchy(all);
    const best = totals.indexOf(Math.max(...totals));
    const figure = (value, label) => el("div", null, el("b", null, value), el("small", null, label));
    host.replaceChildren(...[
        el("h1", null, `Récoltes estimées en ${yearOf()}`),
        el("div", { class: "figures" }, figure(range(all), "sur l'année"), figure(MONTHS[best], `le plus gros mois, environ ${number(totals[best], 0)} kg`),
            figure(`${fed("low")} à ${fed("high")} personnes`, "nourries en légumes toute l'année, à 300 g par jour, sans compter les pommes de terre"),
            figure(`${number(starch.low, 1)} à ${number(starch.high, 1)} personnes`, "nourries en féculents toute l'année, pour un repas par jour (300 g de pommes de terre ou l'équivalent)")),
        el("section", { class: "card" }, el("h2", null, "Par mois"), chart(types, totals),
            el("p", { class: "legend" }, types.map(({ type, label }) => el("span", null, el("i", { class: `key ${type}` }), label)))),
        el("section", { class: "card" }, el("h2", null, "Par type et par culture"), el("div", { class: "scroll" }, table(types, all, totals)),
            el("p", { class: "note" }, "En kg, au milieu de l'estimation. La colonne « Année » donne la fourchette.")),
        starch.list.length > 0 && el("section", { class: "card", id: "starch" }, el("h2", null, "D'où viennent les féculents"),
            el("ul", null, starch.list.map(({ crop, low, high }) => el("li", null, picture(crop.id, 24), el("span", null, crop.name, VEGETABLES.includes(crop.group) && el("small", null, "compte aussi comme légume")),
                el("b", null, `${number(low, 2)} à ${number(high, 2)} pers.`)))),
            el("p", { class: "note" }, "Compté en équivalent pommes de terre, d'après l'énergie : 1 kg de blé en vaut environ 4, 1 kg de haricots frais moins d'un demi. "
                + "Ce qui compte aussi comme légume est dans les deux estimations : elles ne s'additionnent donc pas. Le pain n'est pas dans le besoin, et le tournesol, surtout gras, n'est pas un féculent.")),
        el("p", { class: "note" }, "Ordres de grandeur pour un potager amateur, avec une culture par an sur chaque planche, sauf celles marquées « Après ». Moins de soleil que souhaité réduit la récolte. "
            + "La météo, la terre et les limaces font le reste. Les arbustes et vivaces ne donnent pleinement qu'après deux ou trois ans, les arbres fruitiers après cinq à dix."),
    ].filter(Boolean));
}

function chart(types, totals) {
    const most = Math.max(...totals);
    const step = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500].find((each) => most / each <= 5) ?? 1000;
    const top = Math.ceil(most / step) * step * 1.08;
    return [el("div", { class: "chart" },
        Array.from({ length: Math.ceil(most / step) }, (_, index) => (index + 1) * step).map((value) => el("div", { class: "rule", css: { bottom: `${value / top * 100}%` } }, el("small", null, number(value)))),
        totals.map((total, month) => el("button", { type: "button", class: "stack", "aria-label": `${MONTHS[month]} : ${whole(total)} kg` },
            types.filter((each) => each.months[month] / top > 0.004).map(({ type, months }) => el("i", { class: type, css: { height: `calc(${months[month] / top * 100}% - 2px)` } })),
            el("span", { class: "tip" }, el("b", null, `${MONTHS[month]} : ${whole(total)} kg`), types.filter((each) => each.months[month] >= 0.05)
                .map(({ type, label, months }) => el("span", null, el("i", { class: `key ${type}` }), label, el("b", null, `${kilos(months[month])} kg`))))))),
    el("div", { class: "axis", "aria-hidden": "true" }, SHORT.map((name, month) => el("small", null, name, el("br"), kilos(totals[month]) && `${whole(totals[month])} kg`)))];
}

function table(types, all, totals) {
    const row = (title, list, months, isTotal) => el("tr", { class: isTotal ? "total" : "" }, el("th", { scope: "row" }, title), months.map((value) => el("td", null, kilos(value))), el("td", null, range(list)));
    return el("table", null,
        el("thead", null, el("tr", null, el("th", { scope: "col" }, "Culture"), SHORT.map((name) => el("th", { scope: "col" }, name)), el("th", { scope: "col" }, "Année"))),
        el("tbody", null, types.map(({ type, label, list, months }) => [
            row([el("i", { class: `key ${type}` }), label], list, months, true),
            list.map((each) => row([picture(each.crop.id, 24), each.crop.name], [each], each.months))]),
        row("Total", all, totals, true)));
}
