/* What to do each month, for what grows in the garden or for everything. */

import { cropOf, crops, picture } from "./crops.js";
import { el, MONTHS } from "./dom.js";
import { yearOf, zonesNow } from "./rotation.js";
import { seasonsOf } from "./seasons.js";
import { on, state } from "./state.js";

const TASKS = [["indoor", "Semer au chaud", "Sous abri, à l'intérieur ou en serre chauffée"], ["sow", "Semer en place", "Directement au potager"],
    ["plant", "Planter", "Repiquer les plants, mettre en terre"], ["harvest", "Récolter", "C'est mûr"]];
const NOTES = {
    1: "Commander les graines, tailler les pommiers hors gel, nettoyer la serre.",
    2: "Premiers semis au chaud. Aérer la terre à la fourche quand elle ne colle plus.",
    3: "Épandre le compost, préparer les planches.",
    4: "Gelées fréquentes la nuit : garder un voile à portée de main.",
    5: "Les Saints de glace, du 11 au 13 mai : attendre la mi-mai pour sortir tomates, courges et basilic, un peu plus en Ardenne.",
    6: "Pailler, tuteurer, éclaircir les semis.",
    7: "Arroser au pied, le matin. Cueillir souvent les haricots et les courgettes.",
    8: "Semer les légumes d'hiver aux places libres.",
    9: "Récolter les courges avant les gelées. Semer un engrais vert.",
    10: "Planter l'ail, rentrer ce qui craint le gel.",
    11: "À la Sainte-Catherine, le 25, tout bois prend racine : planter petits fruits et arbres.",
    12: "Protéger les poireaux du gel, laisser la terre couverte.",
};

let host, month = new Date().getMonth() + 1, all = null;

export function start(element) {
    host = element;
    on("garden page year", () => document.body.dataset.page === "calendar" && draw());
}

function draw() {
    const places = new Map();
    for (const zone of zonesNow()) {
        const grown = zone.crops.map(cropOf);
        seasonsOf(grown).forEach(({ tasks }, index) => {
            const { id } = grown[index];
            places.set(id, [...(places.get(id) ?? []), { name: zone.name, tasks }]);
        });
    }
    for (const { crop } of state.garden.obstacles) {
        const count = state.garden.obstacles.filter((each) => each.crop === crop).length;
        crop && places.set(crop, [{ name: `${count} ${count > 1 ? "arbres" : "arbre"}`, tasks: cropOf(crop) }]);
    }
    const isAll = all ?? places.size === 0;
    const shown = crops.filter(({ id }) => isAll || places.has(id));
    // In the garden, a crop that comes after another has its own dates
    const where = ({ id }, key, when) => (places.get(id) ?? []).filter(({ tasks }) => tasks[key].includes(when)).map(({ name }) => name);
    const isDue = (crop, key, when) => (places.has(crop.id) ? where(crop, key, when).length > 0 : crop[key].includes(when));
    const now = new Date().getMonth() + 1;
    host.replaceChildren(
        el("div", { class: "top" },
            el("h1", null, `Au potager en ${MONTHS[month - 1]} ${yearOf()}`),
            el("div", { class: "switch", role: "group", "aria-label": "Cultures montrées" },
                [[false, "Mes cultures"], [true, "Toutes"]].map(([value, label]) => el("button", { type: "button", "aria-pressed": String(isAll === value), onclick: () => { all = value; draw(); } }, label)))),
        el("div", { class: "months", role: "group", "aria-label": "Mois" }, MONTHS.map((name, index) => el("button", {
            type: "button", "aria-pressed": String(month === index + 1), class: index + 1 === now ? "now" : "", onclick: () => { month = index + 1; draw(); } }, name))),
        el("p", { class: "advice" }, NOTES[month]),
        shown.length ? el("div", { class: "tasks" }, TASKS.map(([key, label, help]) => {
            const due = shown.filter((crop) => isDue(crop, key, month));
            return el("section", { class: "card" }, el("h2", null, el("i", { class: `task ${key}` }), label), el("p", { class: "note" }, help),
                due.length ? el("ul", null, due.map((crop) => el("li", null, picture(crop.id, 30), el("span", null, crop.name, places.has(crop.id) && el("small", null, [key === "harvest" && crop.ornamental && "en fleur", ...where(crop, key, month)].filter(Boolean).join(", "))))))
                    : el("p", { class: "none" }, "Rien ce mois-ci."));
        })) : el("p", { class: "card note" }, "Rien n'est planté pour l'instant. Ajoutez des cultures à vos planches, dans le plan."),
        shown.length > 0 && year(shown, now, isDue));
}

function year(shown, now, isDue) {
    const cells = (crop) => MONTHS.map((name, index) => {
        const due = TASKS.filter(([key]) => isDue(crop, key, index + 1));
        return el("td", { class: index + 1 === month ? "chosen" : "", title: due.length ? `${crop.name}, ${name} : ${due.map(([key, label]) => (key === "harvest" && crop.ornamental ? "en fleur" : label.toLowerCase())).join(", ")}` : null },
            TASKS.map(([key]) => el("i", { class: due.some(([each]) => each === key) ? `task ${key}` : "" })), el("span", { class: "hidden" }, due.map(([, label]) => label).join(", ")));
    });
    return el("section", { class: "card year" },
        el("h2", null, "L'année"),
        el("p", { class: "legend" }, TASKS.map(([key, label]) => el("span", null, el("i", { class: `task ${key}` }), label))),
        el("div", { class: "scroll" }, el("table", null,
            el("thead", null, el("tr", null, el("th", { scope: "col" }, "Culture"), MONTHS.map((name, index) => el("th", { scope: "col", class: index + 1 === now ? "now" : "" }, el("abbr", { title: name }, name.slice(0, name.startsWith("jui") ? 4 : 3)))))),
            el("tbody", null, shown.map((crop) => el("tr", null, el("th", { scope: "row" }, picture(crop.id, 24), crop.name), cells(crop)))))),
        el("p", { class: "note" }, "Dates indicatives pour la moyenne et la basse Belgique. En Ardenne, comptez deux à trois semaines de plus au printemps."));
}
