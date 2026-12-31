/* The garden that is open, what is shown of it, and how it is saved. All the parts of the page share this.
 *
 * garden: {name, first and years: see rotation.js, heading, outline: points or null,
 *          zones: [{id, kind, name, points, crops: [key of crop: see crops.js]}],
 *          obstacles: [{id, kind, points, height, and radius or width, and crop for a fruit tree}]}. Points are in metres on the plan: see geo.js. */

import { cropOf } from "./crops.js";
import { say } from "./dom.js";

/** From October on, one thinks of the next year. */
const coming = () => new Date().getFullYear() + (new Date().getMonth() >= 9 ? 1 : 0);
export const NEW = { name: "Mon potager", first: coming(), years: {}, heading: 0, outline: null, zones: [], obstacles: [] };

/** `side` is the size that is dropped on the plan, in metres. */
export const ZONES = {
    bed: { label: "Planche", grows: true, side: [4, 1.2] },
    greenhouse: { label: "Serre", grows: true, side: [4, 2.5] },
    orchard: { label: "Petits fruits", grows: true, side: [5, 1.5] },
    herbs: { label: "Aromatiques", grows: true, side: [2, 1] },
    flowers: { label: "Fleurs", grows: true, side: [3, 1] },
    lawn: { label: "Pelouse", side: [6, 4] },
    path: { label: "Allée", side: [6, 0.8] },
    terrace: { label: "Terrasse", side: [5, 3] },
    compost: { label: "Compost", side: [1.2, 1.2] },
    pond: { label: "Mare", side: [2.5, 2] },
};
export const OBSTACLES = {
    house: { label: "Maison", height: 7, most: 20, side: [10, 8] },
    shed: { label: "Abri", height: 2.5, most: 6, side: [3, 2] },
    wall: { label: "Mur", height: 2, most: 6, width: 0.25, long: 5 },
    fence: { label: "Clôture", height: 1.8, most: 3, width: 0.1, long: 5 },
    mesh: { label: "Grillage", height: 1.2, most: 3, width: 0.1, long: 5, isClear: true },        // the sun goes through
    hedge: { label: "Haie", height: 2, most: 8, width: 0.8, long: 5 },
    tree: { label: "Arbre", height: 7, most: 30, radius: 2.5 },
    fruitier: { label: "Arbre fruitier", height: 4, most: 30, radius: 2, crop: "pommier" },
    conifer: { label: "Conifère", height: 9, most: 30, radius: 1.8 },
};

export const state = {
    garden: structuredClone(NEW), selected: null, tool: null, crop: null,
    view: "sun", period: "season", year: 0, minute: 13 * 60 + 30,
    months: null, grid: null, solids: null,
};

const listeners = {};
export const on = (names, action) => names.split(" ").forEach((name) => (listeners[name] ??= []).push(action));
export const emit = (name, detail) => (listeners[name] ?? []).forEach((action) => action(detail));

export const shapes = () => [...state.garden.zones, ...state.garden.obstacles];
export const selected = () => shapes().find(({ id }) => id === state.selected) ?? null;
export const newId = () => crypto.getRandomValues(new Uint32Array(2)).join("");

export function select(id) {
    if (state.selected !== id) {
        state.selected = id;
        emit("selection");
    }
}

export function setTool(tool) {
    state.tool = tool;
    if (tool) {
        select(null);
    }
    emit("tool");
}

export function show(changes) {
    Object.assign(state, changes);
    emit("view");
}

/* Changes. While something is dragged, touch() shows it. commit() makes it a step that can be undone, and saves it. */

let last = "";
const past = [], future = [];

export const touch = () => emit("garden", { done: false });

export function commit() {
    const now = JSON.stringify(state.garden);
    if (now !== last) {
        past.push(last);
        past.splice(0, past.length - 100);
        future.length = 0;
        last = now;
        save();
    }
    emit("garden", { done: true });
}

export function change(action) {
    action(state.garden);
    commit();
}

function step(from, to) {
    if (from.length) {
        to.push(last);
        last = from.pop();
        state.garden = JSON.parse(last);
        if (!selected() && state.selected !== "outline") {
            select(null);
        }
        save();
        emit("garden", { done: true });
    }
}
export const undo = () => step(past, future);
export const redo = () => step(future, past);
export const canUndo = () => past.length > 0;
export const canRedo = () => future.length > 0;

/** Back to the last step: what a finger began and didn't finish. */
export function revert() {
    state.garden = JSON.parse(last);
    emit("garden", { done: true });
}

/* The garden is kept in the browser. It can also be written in a file, to keep a copy or to take it to another device */

const PLACE = "almanax-garden";

function save() {
    try {
        localStorage.setItem(PLACE, last);
        emit("saving", "Enregistré");
    } catch {
        emit("saving", "Non enregistré");
        say("Ce navigateur ne peut pas garder le jardin. Enregistrez-le dans un fichier : menu ⋯ en haut.", true);
    }
}

const isNumber = (value, most = 10000) => typeof value === "number" && Math.abs(value) <= most;
const isLine = (points, least) => Array.isArray(points) && points.length >= least && points.length <= 500 && points.every((point) => Array.isArray(point) && point.length === 2 && point.every((each) => isNumber(each)));
const text = (value, instead) => (typeof value === "string" ? value.slice(0, 60) : instead);
const known = (crops) => (Array.isArray(crops) ? [...new Set(crops.filter((key) => cropOf(key) && !cropOf(key).tree))] : []);

/** A garden that comes from outside, with only what this page knows. Throws when it isn't one. */
export function checked(garden) {
    if (!isNumber(garden?.heading) || !Array.isArray(garden.zones) || !Array.isArray(garden.obstacles) || garden.zones.length + garden.obstacles.length > 1000) {
        throw new Error("not a garden");
    }
    const has = (list, kind) => Object.hasOwn(list, kind);
    return {
        name: text(garden.name, NEW.name), first: Number.isInteger(garden.first) && garden.first > 2000 && garden.first < 2200 ? garden.first : NEW.first,
        years: Object.fromEntries([1, 2].filter((index) => garden.years?.[index] && typeof garden.years[index] === "object")
            .map((index) => [index, Object.fromEntries(Object.entries(garden.years[index]).map(([id, crops]) => [id, known(crops)]))])),
        heading: garden.heading, outline: isLine(garden.outline, 3) ? garden.outline : null,
        zones: garden.zones.filter((zone) => zone && has(ZONES, zone.kind) && isLine(zone.points, 3))
            .map(({ id, kind, name, points, crops }) => ({ id: text(id, newId()), kind, name: text(name, ZONES[kind].label), points, crops: known(crops) })),
        obstacles: garden.obstacles.filter((each) => each && has(OBSTACLES, each.kind) && isLine(each.points, OBSTACLES[each.kind].radius ? 1 : OBSTACLES[each.kind].width ? 2 : 3)).map(({ id, kind, points, height, radius, width, crop }) => {
            const model = OBSTACLES[kind];
            const size = (value, instead) => (isNumber(value, 100) && value > 0 ? value : instead);
            return { id: text(id, newId()), kind, points, height: size(height, model.height), ...(model.radius && { radius: size(radius, model.radius) }), ...(model.width && { width: size(width, model.width) }), ...(model.crop && { crop: cropOf(crop)?.tree ? crop : model.crop }) };
        }),
    };
}

/** Put a garden in the place of this one. It can be undone. */
export function open(content) {
    const read = JSON.parse(content);
    const garden = checked(read?.garden ?? read);       // before, a file had its revision around it
    select(null);
    change(() => { state.garden = garden; });
}

export const written = () => JSON.stringify(state.garden, null, 1);

export function load() {
    let kept = null;
    try {
        kept = localStorage.getItem(PLACE);
        state.garden = kept ? checked(JSON.parse(kept)) : structuredClone(NEW);
    } catch {
        if (kept) {
            localStorage.setItem(`${PLACE}-illisible`, kept);       // nothing is thrown away
        }
        say("Le jardin gardé dans ce navigateur n'a pas pu être lu.", true);
    }
    last = JSON.stringify(state.garden);
    // Another tab changed it: this one follows, instead of erasing it later
    window.addEventListener("storage", ({ key, newValue }) => {
        if (key === PLACE && newValue && newValue !== last) {
            past.push(last);
            future.length = 0;
            last = newValue;
            state.garden = JSON.parse(newValue);
            if (!selected() && state.selected !== "outline") {
                select(null);
            }
            emit("garden", { done: true });
        }
    });
}
