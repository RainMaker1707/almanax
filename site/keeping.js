/* How to keep what was harvested: keeping.json, by the place where each crop waits best. */

import { crops, picture } from "./crops.js";
import { ask, el, MONTHS } from "./dom.js";
import { harvests, range } from "./harvest.js";
import { runs } from "./seasons.js";
import { zonesNow } from "./rotation.js";
import { on, state } from "./state.js";

/** Temperature, humidity, light, air: then what to know. */
export const PLACES = {
    ground: ["Au potager, en place", "Dehors", "Celle du sol", "Sans importance", "Libre", "Ces légumes supportent le gel : on les cueille au besoin. Pailler le pied pour pouvoir encore arracher quand il gèle."],
    cellar: ["Cave fraîche et humide", "0 à 5 °C", "85 à 95 %", "Noir", "Un peu d'aération", "Dans des caisses de sable à peine humide, sans que les légumes se touchent. Sans cave : un silo enterré, ou un garage hors gel."],
    potato: ["Cave noire, un peu moins froide", "6 à 10 °C", "85 à 90 %", "Noir complet", "Aéré", "La lumière les verdit et les rend toxiques ; sous 5 °C, elles deviennent sucrées. Loin des oignons, qui les font germer."],
    dry: ["Local sec et frais", "0 à 10 °C", "60 à 70 %", "Plutôt sombre", "Très aéré", "Grenier, garage ou abri hors gel. En tresses, en filets ou en cagettes sur une seule couche. L'humidité les fait pourrir ou germer."],
    warm: ["Pièce sèche et tempérée", "12 à 16 °C", "50 à 70 %", "Sans soleil direct", "Aéré", "Une chambre peu chauffée convient mieux qu'une cave humide. Posées sur du carton, sans se toucher."],
    cool: ["Au frais, sans grand froid", "8 à 12 °C", "85 à 90 %", "Sombre", "Normal", "Un cellier, ou le haut du frigo pour quelques jours : le grand froid les abîme."],
    grain: ["Bocal fermé, au sec", "10 à 18 °C", "Moins de 60 %", "Sombre", "Fermé, à l'abri des souris", "Le grain doit être bien sec : il craque sous la dent. Trois jours au congélateur avant de le ranger tuent les insectes qui s'y cachent."],
    room: ["À température de la pièce", "15 à 20 °C", "Normale", "Clair, sans soleil direct", "Normal", "Le frigo leur enlève leur goût."],
    fridge: ["Bac à légumes du frigo", "2 à 5 °C", "90 à 95 %", "Noir", "Sachet percé ou linge humide", "À manger vite. Pour plus tard, transformer le jour de la cueillette."],
};
export const WAYS = { freezer: "Congélateur", jar: "Bocaux stérilisés", dry: "Séchage", ferment: "Lactofermentation", vinegar: "Vinaigre", jam: "Confiture" };

let host, advice = {}, all = null;

export async function load() {
    advice = await ask("keeping.json");
}

export function start(element) {
    host = element;
    on("garden page sun year", () => document.body.dataset.page === "keeping" && draw());
}

/** The month until which it keeps as it is, after its last harvest. Counted with the shortest time. */
export function until(crop) {
    const { months } = advice[crop.id];
    return months ? (runs(crop.harvest).at(-1)[1] + months - 1) % 12 + 1 : null;
}

function draw() {
    const grown = new Map(harvests({ zones: zonesNow(), obstacles: state.garden.obstacles }, state.grid).map((each) => [each.crop.id, each]));
    const isAll = all ?? grown.size === 0;
    const shown = crops.filter(({ id, ornamental }) => !ornamental && (isAll || grown.has(id)));
    host.replaceChildren(
        el("div", { class: "top" }, el("h1", null, "Conserver ses récoltes"),
            el("div", { class: "switch", role: "group", "aria-label": "Cultures montrées" }, [[false, "Mes cultures"], [true, "Toutes"]].map(([value, label]) =>
                el("button", { type: "button", "aria-pressed": String(isAll === value), onclick: () => { all = value; draw(); } }, label)))),
        safety(),
        ...(shown.length ? Object.entries(PLACES).map(([place, facts]) => section(facts, shown.filter(({ id }) => advice[id].place === place), grown)).filter(Boolean)
            : [el("p", { class: "card note" }, "Rien n'est planté pour l'instant.")]),
        el("p", { class: "note" }, "Durées indicatives, pour des légumes sains, mûrs et cueillis par temps sec. Trier souvent : un seul qui pourrit gâte les autres."));
}

function safety() {
    return el("section", { class: "card safety" }, el("h2", null, "Bocaux : à savoir avant de commencer"), el("ul", null,
        el("li", null, el("b", null, "Légumes peu acides"), " (haricots, carottes, pois, betteraves nature, courges…) : l'eau bouillante ne suffit pas contre le botulisme. Il faut un autoclave à pression, ou choisir le congélateur, le vinaigre ou la lactofermentation."),
        el("li", null, el("b", null, "Tomates"), " : ajouter du jus de citron avant de stériliser, car toutes ne sont pas assez acides."),
        el("li", null, el("b", null, "Ail et herbes dans l'huile"), " : au frigo quelques jours, ou au congélateur. Jamais au placard."),
        el("li", null, el("b", null, "Lactofermentation"), " : 20 à 30 g de sel par litre d'eau, légumes toujours sous le liquide, puis au frais."),
        el("li", null, "Un couvercle bombé, un bocal qui fuit ou une odeur suspecte : jeter sans goûter.")));
}

function section([title, temperature, humidity, light, air, note], list, grown) {
    if (!list.length) {
        return null;
    }
    return el("section", { class: "card" }, el("h2", null, title),
        el("dl", { class: "conditions" }, [["Température", temperature], ["Humidité", humidity], ["Lumière", light], ["Air", air]].map(([name, value]) => el("div", null, el("dt", null, name), el("dd", null, value)))),
        el("p", { class: "note" }, note),
        el("div", { class: "scroll" }, el("table", null,
            el("thead", null, el("tr", null, ["Culture", "Tel quel", "Pour plus longtemps", "Conseil"].map((name) => el("th", { scope: "col" }, name)))),
            el("tbody", null, list.map((crop) => {
                const { time, ways, tip } = advice[crop.id];
                const end = until(crop);
                return el("tr", { "data-keep": crop.id },
                    el("th", { scope: "row" }, picture(crop.id, 30), el("span", null, crop.name, grown.has(crop.id) && el("small", null, `${range([grown.get(crop.id)])} attendus`))),
                    el("td", null, el("b", null, time), end && el("small", null, `au moins jusqu'en ${MONTHS[end - 1]}`)),
                    el("td", null, ways.length ? el("ul", null, ways.map(({ way, time: lasts, how }) => el("li", null, el("b", null, `${WAYS[way]}, ${lasts}`), ` : ${how}`))) : "À manger frais."),
                    el("td", null, tip));
            })))));
}
