/* The side of the plan: how much sun there is, what is selected, and what can grow there. */

import { crops, cropOf, fit, FIT, otherForm, otherTurn, picture, planting, trees } from "./crops.js";
import { draggable, el, isTouch, menu, MONTHS, number, say } from "./dom.js";
import { areaOf } from "./geo.js";
import { duplicate, light, remove, zoneAt } from "./plan.js";
import { cropsOf, crowded, exchange, isByHand, proposeAgain, setCrops, setYear, stays, tooSoon, YEARS, yearOf } from "./rotation.js";
import { runs } from "./seasons.js";
import { crownLight } from "./shade.js";
import { change, commit, OBSTACLES, on, select, selected, show, state, touch, ZONES } from "./state.js";
import { classOf, shares, valuesOf, within } from "./sun.js";

export const CLASSES = {
    sun: { mark: "☀", label: "Ensoleillé", text: "6 h et plus" },
    half: { mark: "⛅", label: "Mi-ensoleillé", text: "3 à 6 h" },
    shade: { mark: "☁", label: "Ombragé", text: "moins de 3 h" },
};
const PERIODS = [["season", "Saison"], ...MONTHS.map((name, index) => [index + 1, name.slice(0, name.startsWith("jui") ? 4 : 3)])];

let sunCard, turnCard, shapeCard, cropCard, list, search, wanted = "";
const open = new Set();

export function start(host) {
    sunCard = el("section", { class: "card", id: "sun-card" });
    turnCard = document.getElementById("turn-card");
    menu(document.getElementById("turn-open"), turnCard, "#years");       // the years stay at hand while it is open
    shapeCard = el("section", { class: "card", id: "shape-card" });
    list = el("div", { class: "crops" });
    search = el("input", { type: "search", placeholder: "Chercher une culture", "aria-label": "Chercher une culture", oninput: () => { wanted = search.value; drawCrops(); } });
    cropCard = el("section", { class: "card", id: "crop-card" });
    host.append(sunCard, shapeCard, cropCard);
    on("sun view", drawSun);
    on("garden selection sun year", (detail) => {
        drawShape();
        if (detail?.done !== false) {       // the lists wait until what is dragged is let go
            drawTurns();
            drawCrops();
        }
    });
    drawSun();
    drawShape();
    drawTurns();
    drawCrops();
}

const drawn = { grid: undefined, period: null, outline: null, at: 0 };        // what the card of the sun shows

function drawSun(detail) {
    const { grid, garden, period } = state;
    if (grid === drawn.grid && period === drawn.period && garden.outline === drawn.outline) {
        return;     // only the time of the live shadows has changed
    }
    if (detail?.done === false && performance.now() - drawn.at < 100) {
        return;     // nobody reads numbers that change faster than ten times a second
    }
    Object.assign(drawn, { grid, period, outline: garden.outline, at: performance.now() });
    const found = grid && garden.outline ? shares(grid, valuesOf(grid, period), garden.outline) : null;
    const total = found && (found.sun + found.half + found.shade);
    const part = (name) => `${number(found[name] / total * 100, 0)} %`, metres = (name) => ` ${number(found[name], 0)} m²`;
    const bars = total ? sunCard.querySelectorAll(".bar span") : [];
    if (detail?.done === false && bars.length === 3) {      // something moves: only its numbers change
        Object.keys(CLASSES).forEach((name, index) => {
            bars[index].style.setProperty("flex-grow", found[name]);
            const [share, surface] = sunCard.querySelector(`[data-class=${name}] dd`).childNodes;
            share.textContent = part(name);
            surface.textContent = metres(name);
        });
        return;
    }
    sunCard.replaceChildren(
        el("h2", null, "Ensoleillement"),
        el("div", { class: "periods", role: "group", "aria-label": "Période" }, PERIODS.map(([value, label]) => el("button", {
            type: "button", class: value === "season" ? "wide" : "", "aria-pressed": String(value === period), title: value === "season" ? "Moyenne d'avril à septembre" : MONTHS[value - 1],
            onclick: () => show({ period: value }) }, label))),
        ...(total ? [
            el("div", { class: "bar", "aria-hidden": "true" }, Object.keys(CLASSES).filter((name) => found[name] / total > 0.005).map((name) => el("span", { class: name, css: { "flex-grow": found[name] } }))),
            el("dl", { class: "shares" }, Object.entries(CLASSES).map(([name, { mark, label, text }]) => el("div", { "data-class": name },
                el("dt", null, el("i", { class: name }, mark), label, el("small", null, text)),
                el("dd", null, el("b", null, part(name)), metres(name))))),
            el("p", { class: "note" }, `Heures de soleil direct par jour${period === "season" ? ", en moyenne d'avril à septembre" : ` en ${MONTHS[period - 1]}`}, par ciel dégagé.`),
        ] : [el("p", { class: "note" }, garden.outline ? "Calcul en cours…" : "Tracez le contour du jardin : ses zones de soleil et d'ombre se calculent toutes seules.")]));
}

/** The sun of each month on a zone, from January. */
function monthly(months) {
    const most = 16;
    return el("figure", { class: "monthly" },
        el("div", { class: "columns" }, months.map((hours, index) => el("div", { class: "column", title: `${MONTHS[index]} : ${number(hours)} h de soleil par jour` },
            el("span", { class: classOf(hours), css: { height: `${Math.max(2, hours / most * 100)}%` } }), el("small", null, MONTHS[index][0].toUpperCase())))),
        el("figcaption", null, "Soleil direct par jour, mois par mois. Maximum : ", `${number(Math.max(...months))} h en ${MONTHS[months.indexOf(Math.max(...months))]}.`));
}

function drawShape() {
    const shape = selected();
    // Not while someone types its name: the field would lose its place
    if (shapeCard.contains(document.activeElement) && document.activeElement.matches("input") && shapeCard.dataset.id === shape?.id && shapeCard.dataset.live) {
        return;
    }
    shapeCard.dataset.id = shape?.id ?? "";
    shapeCard.hidden = !shape && state.selected !== "outline";
    if (state.selected === "outline" && state.garden.outline) {
        return shapeCard.replaceChildren(heading("Contour du jardin", false), el("p", { class: "note" },
            `${number(areaOf(state.garden.outline), 0)} m². Tirez un point pour le déplacer, un petit point pour en ajouter un ; double-cliquez pour en retirer un. Tirez l'intérieur pour déplacer tout le jardin.`));
    }
    if (!shape) {
        return;
    }
    if (state.garden.obstacles.includes(shape)) {
        return drawObstacle(shape);
    }
    const kind = ZONES[shape.kind];
    const sun = state.grid && within(state.grid, shape.points, "season");
    const name = el("input", { class: "name", value: shape.name, maxlength: 40, "aria-label": "Nom de la zone",
        oninput: () => { shapeCard.dataset.live = "1"; shape.name = name.value; touch(); }, onchange: () => { delete shapeCard.dataset.live; shape.name = name.value.trim() || kind.label; commit(); } });
    const planted = kind.grows ? planting({ ...shape, crops: cropsOf(shape) }) : [];
    const foes = planted.flatMap(({ crop, season }, index) => planted.slice(index + 1).filter((other) => other.season.turn === season.turn && (crop.foes.includes(other.crop.id) || other.crop.foes.includes(crop.id)))
        .map((other) => `${crop.name} et ${other.crop.name.toLowerCase()} se gênent : mieux vaut les séparer.`));
    shapeCard.replaceChildren(...[
        heading(name, true),
        el("p", { class: "facts" }, `${kind.label}, ${number(areaOf(shape.points))} m²`, sun && el("span", { class: `badge ${classOf(sun.hours)}` },
            `${CLASSES[classOf(sun.hours)].mark} ${CLASSES[classOf(sun.hours)].label}, ${number(sun.hours)} h/jour`)),
        sun && monthly(sun.months),
        kind.grows && el("h3", null, `Plantations ${yearOf()}`),
        kind.grows && (planted.length ? el("ul", { class: "planted" }, planted.map(({ crop, count, season }) => {
            const suits = sun ? fit(crop, classOf(sun.hours)) : null;
            return el("li", null, picture(crop.id, 28), el("span", null, cropOf(crop.id).name, el("small", null, crop.dwarf && `${crop.isDwarf ? "variété naine" : crop.tall}, `, `environ ${number(count, 0)} ${count > 1 ? "plants" : "plant"}`,
                suits === "bad" || suits === "hot" ? el("em", null, ` · ${FIT[suits].toLowerCase()}`) : null),
                crop.isAfter && el("small", null, season.turn ? whenOf(season, crop.ornamental) : "n'a pas le temps de suivre : partage la planche")),
                (crop.isAfter || season.canFollow) && el("button", { type: "button", class: "form", role: "switch", "aria-checked": String(Boolean(crop.isAfter)), "aria-label": `${cropOf(crop.id).name} : après les autres`,
                    title: crop.isAfter ? "Vient après, sur toute la planche. Touchez pour partager la planche" : "Partage la planche. Touchez pour faire venir cette culture après, sur toute la planche",
                    onclick: () => change(() => setCrops(shape, cropsOf(shape).map((key) => (key === crop.key ? otherTurn(crop) : key)))) }, "Après"),
                crop.dwarf && el("button", { type: "button", class: "form", role: "switch", "aria-checked": String(Boolean(crop.isDwarf)), "aria-label": `${cropOf(crop.id).name} : variété naine`,
                    title: crop.isDwarf ? `Variété naine. Touchez pour la prendre ${crop.tall}` : `Variété ${crop.tall}. Touchez pour la prendre naine`,
                    onclick: () => change(() => setCrops(shape, cropsOf(shape).map((key) => (key === crop.key ? otherForm(crop) : key)))) }, "Nain"),
                el("button", { type: "button", class: "plain", "aria-label": `Retirer ${crop.name}`, title: "Retirer", onclick: () => change(() => setCrops(shape, cropsOf(shape).filter((key) => key !== crop.key))) }, "✕"));
        })) : el("p", { class: "note" }, isTouch ? "Rien encore. Touchez une culture ci-dessous, puis « Planter »." : "Rien encore. Glissez une culture d'en dessous jusqu'à cette zone.")),
        planted.length > 0 && yearBand(planted),
        ...(kind.grows ? tooSoon(shape) : []).map(({ family, years }) => el("p", { class: "warning" }, `${family} : déjà ici ${years === 1 ? "l'année d'avant" : `il y a ${years} ans`}. Mieux vaut attendre trois à quatre ans.`)),
        ...foes.map((text) => el("p", { class: "warning" }, text)),
    ].filter(Boolean));
}

const whenOf = ({ tasks }, isFlower) => `${tasks.sow.length ? "semis" : "plantation"} ${months([...tasks.sow, ...tasks.plant])}, ${isFlower ? "en fleur" : "récolte"} ${months(tasks.harvest)}`;

/** The year of a bed, a line for each crop: started, growing, harvested. */
function yearBand(planted) {
    const kinds = { sow: "Semer", plant: "Planter", growing: "Pousse", harvest: "Récolter" };
    const isTurning = planted.some(({ season }) => season.turn);
    return el("figure", { class: "band" },
        planted.toSorted((a, b) => a.season.turn - b.season.turn).map(({ crop, season: { turn, tasks, growing } }) => {
            // One after the other: only what follows in this year, not the winter before nor what is planted for the next one
            const first = Math.min(...tasks.sow, ...tasks.plant), last = Math.max(...tasks.harvest);
            const isShown = (month) => !isTurning || (turn ? month >= first : month <= last);
            const has = Object.fromEntries(Object.entries({ ...tasks, growing: growing.filter((month) => ![...tasks.sow, ...tasks.plant].includes(month)) })
                .filter(([kind]) => kinds[kind]).map(([kind, list_]) => [kind, list_.filter(isShown)]));
            return el("div", { class: "line", role: "img", "aria-label": `${crop.name} : ${["sow", "plant", "harvest"].filter((kind) => has[kind].length).map((kind) => `${kinds[kind].toLowerCase()} ${months(has[kind])}`).join(", ")}` },
                picture(crop.id, 20), MONTHS.map((name, index) => {
                    const now = Object.keys(kinds).filter((kind) => has[kind].includes(index + 1));
                    return el("span", { title: now.length ? `${crop.name}, ${name} : ${now.map((kind) => kinds[kind].toLowerCase()).join(", ")}` : null }, now.map((kind) => el("i", { class: `task ${kind}` })));
                }));
        }),
        el("div", { class: "line", "aria-hidden": "true" }, el("span"), MONTHS.map((name) => el("small", null, name[0].toUpperCase()))),
        el("figcaption", null, Object.entries(kinds).map(([kind, label]) => el("span", null, el("i", { class: `task ${kind}` }), label))));
}

function heading(title, canCopy) {
    return el("div", { class: "heading" }, typeof title === "string" ? el("h2", null, title) : title,
        canCopy && el("button", { type: "button", class: "plain", onclick: duplicate, title: "Copier à côté" }, "Dupliquer"),
        el("button", { type: "button", class: "plain danger", onclick: remove, title: "Supprimer (Suppr)" }, "Supprimer"));
}

function drawObstacle(shape) {
    const kind = OBSTACLES[shape.kind];
    if (shapeCard.contains(document.activeElement) && document.activeElement.type === "range") {
        return;     // it is being pulled
    }
    const text = el("output", null, `${number(shape.height)} m`);
    const show_ = (event) => { shape.height = Number(event.target.value); text.textContent = `${number(shape.height)} m`; };
    shapeCard.replaceChildren(
        heading(cropOf(shape.crop)?.name ?? kind.label, true),
        ...(shape.crop && state.months ? [placeOf(shape)] : []),
        ...(shape.kind === "tree" || shape.crop ? [fruits(shape)] : []),
        el("label", { class: "height" }, "Hauteur", el("input", { type: "range", min: 0.5, max: kind.most, step: 0.1, value: shape.height,
            oninput: (event) => { show_(event); touch(); }, onchange: (event) => { show_(event); commit(); } }), text),
        ...(["fence", "mesh"].includes(shape.kind) ? [el("button", { type: "button", class: "form", role: "switch", "aria-checked": String(Boolean(kind.isClear)),
            onclick: () => change(() => { shape.kind = kind.isClear ? "fence" : "mesh"; }) }, "Grillage, laisse passer le soleil")] : []),
        el("p", { class: "note" }, kind.isClear ? "Comme un grillage à poules : il ne fait pas d'ombre." : shape.crop ? cropOf(shape.crop).tip : shape.kind === "tree" ? "Un arbre à feuilles laisse passer un peu de lumière l'été, et davantage l'hiver. Tirez le point pour élargir sa couronne."
            : shape.radius ? "Il garde ses aiguilles : son ombre reste la même toute l'année. Tirez le point pour l'élargir."
                : "Son ombre est comptée dans l'ensoleillement."));
}

/** Which fruit a tree gives. It takes the usual size of its kind, unless someone has changed its size. */
function fruits(shape) {
    const isUsual = ([height, radius]) => shape.height === height && shape.radius === radius;
    const choose = (crop) => change(() => {
        const usual = cropOf(shape.crop)?.tree ?? [OBSTACLES[shape.kind].height, OBSTACLES[shape.kind].radius];
        if (crop && isUsual(usual)) {
            [shape.height, shape.radius] = crop.tree;
        }
        shape.kind = crop ? "fruitier" : "tree";
        crop ? shape.crop = crop.id : delete shape.crop;
    });
    return el("div", { class: "fruits", role: "group", "aria-label": "Fruits de cet arbre" },
        [null, ...trees()].map((crop) => el("button", { type: "button", "aria-pressed": String(crop?.id === shape.crop), "data-tree": crop?.id ?? "", onclick: () => choose(crop) },
            crop && picture(crop.id, 24), crop?.name ?? "Sans fruits", crop && el("small", null, marksOf(crop)))));
}

const marksOf = (crop) => crop.sun.map((name) => CLASSES[name].mark).join("");

/** The sun that a fruit tree wants, and the one that it has where it stands. */
function placeOf(shape) {
    const crop = cropOf(shape.crop), hours = crownLight(shape), light = classOf(hours), suits = fit(crop, light);
    return el("div", { class: "place" },
        el("p", null, "Où le mettre : ", el("b", null, crop.sun.map((name) => `${CLASSES[name].mark} ${CLASSES[name].label.toLowerCase()} (${CLASSES[name].text})`).join(", ou à défaut "))),
        el("p", null, "Ici : ", el("span", { class: `badge ${light}` }, `${CLASSES[light].mark} ${CLASSES[light].label}, ${number(hours)} h/jour`), " ", el("span", { class: `fit ${suits}` }, FIT[suits])));
}

/* Three years, bed by bed */

function drawTurns() {
    const zones = state.garden.zones.filter(({ kind }) => ZONES[kind].grows);
    if (!zones.some(({ crops: grown }) => grown.length)) {
        return turnCard.replaceChildren(el("h2", null, "Rotation sur 3 ans"), el("p", { class: "note" }, "Plantez d'abord quelque chose : les deux années suivantes seront proposées ici."));
    }
    const full = crowded();
    turnCard.replaceChildren(...[
        el("h2", null, "Rotation sur 3 ans"),
        el("p", { class: "note" }, `${isTouch ? "Maintenez une case, puis glissez-la" : "Glissez une case"} sur une autre de la même année pour les échanger. Les vivaces, marquées ⚓, ne bougent pas.`),
        el("table", { class: "turns" },
            el("thead", null, el("tr", null, el("td"), YEARS.map((index) => el("th", { scope: "col", class: index === state.year ? "now" : "" }, String(yearOf(index)),
                el("small", null, index === 0 ? "votre plan" : isByHand(index) ? "modifiée" : "proposée"))))),
            el("tbody", null, zones.map((zone) => el("tr", null, el("th", { scope: "row" }, zone.name), YEARS.map((index) => el("td", { class: index === state.year ? "now" : "" }, cell(zone, index))))))),
        ...YEARS.filter((index) => isByHand(index)).map((index) => el("button", { type: "button", class: "main", onclick: () => change(() => proposeAgain(index)) }, `Reproposer ${yearOf(index)}`)),
        ...full.map(({ family, beds, most }) => el("p", { class: "warning" }, `${family} sur ${beds} planches : pour ne pas revenir avant trois ans, il en faudrait ${most || "moins d'une"} au plus. Regroupez-les si possible.`)),
    ]);
}

function cell(zone, index) {
    const grown = cropsOf(zone, index);
    const soon = tooSoon(zone, index);
    const names = grown.map((id) => cropOf(id).name + (stays(id) ? " (reste)" : "")).join(", ") || "rien";
    const text = `${zone.name}, ${yearOf(index)} : ${names}${soon.length ? `. ${soon.map(({ family }) => family).join(", ")} : trop tôt` : ""}`;
    const cellAt = (x, y) => { const at = x === null ? null : document.elementFromPoint(x, y)?.closest("[data-year]"); return at && Number(at.dataset.year) === index && at.dataset.zone !== zone.id ? at : null; };
    return draggable(el("button", { type: "button", class: soon.length ? "soon" : "", "data-zone": zone.id, "data-year": index, title: text, "aria-label": text },
        grown.map((id) => el("span", { class: stays(id) ? "stays" : "" }, picture(id, 22))), !grown.length && "–"), {
        ghost: () => picture(grown[0] ?? "laitue", 48),
        over: (x, y) => { turnCard.querySelectorAll(".target").forEach((each) => each.classList.remove("target")); cellAt(x, y)?.classList.add("target"); },
        drop: (x, y) => {
            const other = state.garden.zones.find(({ id }) => id === cellAt(x, y)?.dataset.zone);
            if (other) {
                change(() => exchange(zone, other, index));
            }
        },
        tap: () => { setYear(index); select(zone.id); },
    });
}

/* What can grow */

const plain = (text) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const months = (list_) => runs(list_).map(([first, last]) => (first === last ? MONTHS[first - 1] : `${MONTHS[first - 1]} à ${MONTHS[last - 1]}`)).join(", ");

function drawCrops() {
    const zone = selected();
    const grows = zone && ZONES[zone.kind]?.grows && state.garden.zones.includes(zone);
    const sun = grows && state.grid ? within(state.grid, zone.points, "season") : null;
    const lit = sun && classOf(sun.hours);
    const order = ["best", "good", "hot", "bad"];
    const found = crops.filter(({ name, family, tree }) => !tree && plain(`${name} ${family}`).includes(plain(wanted.trim())));
    if (lit) {
        found.sort((a, b) => order.indexOf(fit(a, lit)) - order.indexOf(fit(b, lit)));
    }
    if (!cropCard.childElementCount) {
        cropCard.append(el("h2"), el("p", { class: "note" }), search, list);
    }
    const [title, note] = cropCard.children;
    title.textContent = grows ? `Cultures pour ${zone.name}` : "Cultures";
    note.textContent = lit ? `Les mieux adaptées à son soleil d'abord. ${isTouch ? "Touchez-en une pour la planter." : "Glissez-les sur une zone, ou touchez-les pour en savoir plus."}` : isTouch ? "Touchez une planche du plan, puis une culture. Ou maintenez une culture et glissez-la jusqu'à la planche." : "Glissez une culture sur une planche, ou touchez-la pour en savoir plus.";
    const kept = list.scrollTop;
    list.replaceChildren(...found.map((crop) => cropRow(crop, lit, grows ? zone : null)));
    if (!found.length) {
        list.append(el("p", { class: "note" }, "Aucune culture de ce nom."));
    }
    list.scrollTop = kept;
}

function cropRow(crop, lit, zone) {
    const suits = lit && fit(crop, lit);
    const button = draggable(el("button", { type: "button", class: "crop", "aria-expanded": String(open.has(crop.id)), "data-crop": crop.id },
        picture(crop.id, 34), el("span", null, crop.name, el("small", null, suits ? el("span", { class: `fit ${suits}` }, FIT[suits]) : crop.family)),
        el("span", { class: "likes", title: `Aime : ${crop.sun.map((name) => CLASSES[name].label.toLowerCase()).join(", puis ")}` }, marksOf(crop))), {
        ghost: () => picture(crop.id, 48),
        over: (x, y) => light(x === null ? null : zoneAt(x, y)),
        drop: (x, y) => {
            const target = zoneAt(x, y);
            light(null);
            if (target) {
                plant(crop, target);
            } else {
                say("Déposez la culture sur une planche, une serre ou un massif.");
            }
        },
        tap: () => {
            open.has(crop.id) ? open.delete(crop.id) : open.add(crop.id);
            drawCrops();
        },
    });
    if (!open.has(crop.id)) {
        return el("div", null, button);
    }
    const facts = [["Semer au chaud", crop.indoor], ["Semer en place", crop.sow], ["Planter", crop.plant], [crop.ornamental ? "En fleur" : "Récolter", crop.harvest]].filter(([, list_]) => list_.length);
    const names = (ids) => ids.map((id) => cropOf(id).name.toLowerCase()).join(", ");
    return el("div", { class: "open" }, button, el("div", { class: "about" },
        el("p", null, crop.tip),
        el("dl", null, facts.map(([label, list_]) => el("div", null, el("dt", null, label), el("dd", null, months(list_)))),
            el("div", null, el("dt", null, "Distances"), el("dd", null, `${crop.gap} cm sur le rang, ${crop.row} cm entre les rangs${crop.dwarf ? ` (${crop.tall}). Nain : ${crop.dwarf.gap} et ${crop.dwarf.row} cm` : ""}`)),
            crop.friends.length > 0 && el("div", null, el("dt", null, "Bons voisins"), el("dd", null, names(crop.friends))),
            crop.foes.length > 0 && el("div", null, el("dt", null, "À éloigner"), el("dd", null, names(crop.foes)))),
        zone && !grownIn(zone, crop) && el("button", { type: "button", class: "main", onclick: () => plant(crop, zone) }, `Planter dans ${zone.name}`)));
}

/** In one form or the other. */
const grownIn = (zone, { id }) => cropsOf(zone).some((key) => cropOf(key).id === id);

function plant(crop, zone) {
    if (grownIn(zone, crop)) {
        return say(`${crop.name} : déjà dans ${zone.name}.`);
    }
    change(() => setCrops(zone, [...cropsOf(zone), crop.id]));
    select(zone.id);
}
