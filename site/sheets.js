/* On a small screen: what is beside the plan comes under it, one sheet at a time, and only when it is asked for.
 * What is selected first shows a small bar: its name, its size, and what is done most often with it. */

import { el, isTouch, number } from "./dom.js";
import { areaOf, distance } from "./geo.js";
import { duplicate, remove } from "./plan.js";
import { OBSTACLES, on, select, selected, state, ZONES } from "./state.js";
import { classOf, within } from "./sun.js";

const small = matchMedia("(max-width: 820px), (max-height: 500px)");
const MARKS = { sun: "☀", half: "⛅", shade: "☁" };
const LABELS = { tools: "＋ Ajouter", panel: "Soleil et cultures" };
let bar;

const opened = () => document.body.dataset.sheet ?? "";

export function show(name) {
    document.body.dataset.sheet = name;
    for (const button of document.querySelectorAll("#sheets [data-sheet]")) {
        const isOpen = button.dataset.sheet === name;
        button.setAttribute("aria-pressed", String(isOpen));
        button.textContent = isOpen ? "▾ Replier" : LABELS[button.dataset.sheet];
    }
    drawBar();
}

const toggle = (name) => show(opened() === name ? "" : name);

export function start() {
    bar = document.getElementById("chosen");
    for (const button of document.querySelectorAll("#sheets [data-sheet]")) {
        button.addEventListener("click", () => toggle(button.dataset.sheet));
    }
    swipe(document.getElementById("sheets"));
    swipe(bar);
    on("tool", () => state.tool && show(""));       // the whole screen to draw
    on("selection", () => {
        if (small.matches) {
            // It stays open from one bed to the next, but a tap never opens it
            show(state.selected && opened() === "panel" ? "panel" : "");
            document.getElementById("panel").scrollTop = 0;
        } else {
            drawBar();
        }
    });
    on("garden sun", drawBar);
    show("");
}

/** Pulled down it folds the sheet, pulled up it opens it. */
function swipe(element) {
    let isSwipe = false;
    // A finger that slides from a button doesn't press it
    element.addEventListener("click", (event) => isSwipe && event.stopPropagation(), true);
    element.addEventListener("pointerdown", (down) => {
        isSwipe = false;
        const stop = (event) => {
            if (event.pointerId !== down.pointerId) {
                return;
            }
            window.removeEventListener("pointerup", stop);
            window.removeEventListener("pointercancel", stop);
            const far = event.clientY - down.clientY;
            isSwipe = Math.hypot(far, event.clientX - down.clientX) > 15;
            if (event.type === "pointerup" && Math.abs(far) > 30 && Math.abs(far) > Math.abs(event.clientX - down.clientX)) {
                show(far > 0 ? "" : opened() || (state.selected ? "panel" : "tools"));
            }
        };
        window.addEventListener("pointerup", stop);
        window.addEventListener("pointercancel", stop);
    });
}

/** "4 × 1,2 m", or its surface when it is not a rectangle. */
export function sizeOf({ points, radius, width }) {
    if (radius) {
        return `${number(radius * 2)} m de large`;
    }
    const sides = points.slice(1).map((point, index) => distance(points[index], point));
    if (width) {
        return `${number(sides.reduce((sum, side) => sum + side, 0))} m de long`;
    }
    const isRectangle = points.length === 4 && Math.abs(distance(points[0], points[2]) - distance(points[1], points[3])) < 0.05 && Math.abs(sides[0] - sides[2]) < 0.05;
    return isRectangle ? `${number(sides[0])} × ${number(sides[1])} m` : `${number(areaOf(points))} m²`;
}

function drawBar() {
    const isOutline = state.selected === "outline" && state.garden.outline;
    const shape = isOutline ? { points: state.garden.outline } : selected();
    document.body.toggleAttribute("data-chosen", Boolean(shape));
    if (!shape) {
        return bar.replaceChildren();
    }
    const grows = ZONES[shape.kind]?.grows && !OBSTACLES[shape.kind];
    const sun = grows && state.grid ? within(state.grid, shape.points, "season") : null;
    const title = isOutline ? "Contour du jardin" : shape.name ?? OBSTACLES[shape.kind].label;
    const facts = [sizeOf(shape), shape.height && `${number(shape.height)} m de haut`, sun && `${MARKS[classOf(sun.hours)]} ${number(sun.hours)} h`].filter(Boolean).join(" · ");
    const isOpen = opened() === "panel";
    const more = isOpen ? "▾ Replier" : grows ? "Cultures" : shape.height ? "Hauteur" : "Détails";
    if (bar.childElementCount && bar.dataset.id === state.selected) {       // the same thing moves: the buttons stay under the finger
        const [name, small_] = bar.querySelector(".what").children;
        [name.textContent, small_.textContent, bar.querySelector(".more").textContent] = [title, facts, more];
        bar.querySelector(".more").setAttribute("aria-expanded", String(isOpen));
        return;
    }
    bar.dataset.id = state.selected;
    bar.replaceChildren(
        el("div", { class: "what" }, el("b", null, title), el("small", null, facts)),
        el("button", { type: "button", class: "done", onclick: () => select(null) }, "OK"),
        el("div", { class: "actions" },
            el("button", { type: "button", class: "more", "aria-expanded": String(isOpen), "aria-controls": "panel", onclick: () => toggle("panel") }, more),
            !isOutline && el("button", { type: "button", onclick: duplicate }, "Copier"),
            el("button", { type: "button", class: "delete", onclick: remove }, "Supprimer")));
}
