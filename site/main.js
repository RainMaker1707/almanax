/* The page: its bar, its tools, the compass and the time. The plan, the panel and the calendar have their own files. */

import * as calendar from "./calendar.js";
import { loadCrops } from "./crops.js";
import { clock, draggable, el, isTouch, menu, MONTHS, say, svg, unsay } from "./dom.js";
import { example } from "./example.js";
import * as harvest from "./harvest.js";
import { compass as pointOf } from "./geo.js";
import * as keeping from "./keeping.js";
import * as panel from "./panel.js";
import * as plan from "./plan.js";
import { canRedo, canUndo, change, commit, emit, load, NEW, OBSTACLES, on, open, redo, select, setTool, show, state, undo, written, ZONES } from "./state.js";
import { sunAt } from "./sun.js";
import { isByHand, proposeAgain, setYear, YEARS, yearOf } from "./rotation.js";
import * as shade from "./shade.js";
import * as sheets from "./sheets.js";

const $ = (id) => document.getElementById(id);

/* The bar */

function startBar() {
    const name = $("garden-name");
    name.addEventListener("input", () => { state.garden.name = name.value; });
    name.addEventListener("change", () => change((garden) => { garden.name = name.value.trim() || "Mon potager"; }));
    on("garden", () => {
        if (document.activeElement !== name) {
            name.value = state.garden.name;
        }
        [$("undo").disabled, $("redo").disabled] = [!canUndo(), !canRedo()];
    });
    on("garden", (detail) => detail?.done !== false && unsay());        // it would undo something else
    on("saving", (text) => { $("saving").textContent = text; });
    $("undo").addEventListener("click", undo);
    $("redo").addEventListener("click", redo);
    window.addEventListener("keydown", (event) => {
        if ((event.ctrlKey || event.metaKey) && !event.target.closest("input:not([type=range])")) {
            const action = { z: event.shiftKey ? redo : undo, y: redo }[event.key.toLowerCase()];
            if (action) {
                event.preventDefault();
                action();
            }
        }
    });
    for (const button of document.querySelectorAll("[data-open]")) {
        button.addEventListener("click", () => {
            document.body.dataset.page = button.dataset.open;
            document.querySelectorAll("[data-open]").forEach((each) => each.setAttribute("aria-pressed", String(each === button)));
            emit("page");
        });
    }
}

/* The tools: pressed to draw, or dragged onto the plan */

function startTools() {
    const tool = (group, kind, label) => {
        const isSame = () => state.tool?.group === group && state.tool.kind === kind;
        const button = draggable(el("button", { type: "button", class: `tool ${kind}`, "data-tool": kind }, icon(kind), label), {
            ghost: () => icon(kind),
            // Under a finger, drawing is hard: it comes at its usual size, to be pulled. The outline is drawn, it has any shape
            tap: () => (isTouch && group !== "outline" ? plan.place(group, kind) : setTool(isSame() ? null : { group, kind })),
            drop: (x, y) => plan.drop(group, kind, x, y),
        });
        on("tool", () => button.setAttribute("aria-pressed", String(isSame())));
        return button;
    };
    const group = (title, ...buttons) => el("div", { class: "group" }, el("h2", null, title), buttons);
    $("tools").append(
        group("1. Le jardin", tool("outline", "outline", "Contour")),
        group("2. Les zones", Object.entries(ZONES).map(([kind, { label }]) => tool("zones", kind, label))),
        group("3. Ce qui fait de l'ombre", Object.entries(OBSTACLES).map(([kind, { label }]) => tool("obstacles", kind, label))));
}

const ICONS = {
    outline: '<path d="M4 6l13-2 4 7-3 10H5z" fill="#a9c77d" stroke="#466b2f" stroke-width="1.6" stroke-dasharray="3 2"/>',
    bed: '<rect x="2" y="6" width="20" height="12" rx="1.5" fill="#7d5a41"/><path d="M5 10h14M5 14h14" stroke="#b9d08b" stroke-width="2" stroke-dasharray="2 2"/>',
    greenhouse: '<path d="M3 21V11l9-7 9 7v10z" fill="#d6ecec" stroke="#6d9a9c" stroke-width="1.4"/><path d="M12 4v17M3 13h18" stroke="#6d9a9c" stroke-width="1.2"/>',
    orchard: '<path d="M12 4C6 4 3 9 4 14s5 7 8 7 7-2 8-7-2-10-8-10z" fill="#6c9a45"/><circle cx="9" cy="11" r="2.2" fill="#c93a62"/><circle cx="15" cy="10" r="2.2" fill="#c93a62"/><circle cx="12" cy="16" r="2.2" fill="#c93a62"/>',
    herbs: '<path d="M12 21V8M12 17l-5-4M12 17l5-4" stroke="#4f8f3f" stroke-width="1.8"/><circle cx="12" cy="6" r="3.2" fill="#6aa24b"/><circle cx="6" cy="11" r="3" fill="#6aa24b"/><circle cx="18" cy="11" r="3" fill="#6aa24b"/>',
    flowers: '<path d="M12 12v10" stroke="#5b8d4a" stroke-width="1.8"/><g fill="#e8742b"><circle cx="12" cy="5" r="3"/><circle cx="16" cy="9" r="3"/><circle cx="12" cy="13" r="3"/><circle cx="8" cy="9" r="3"/></g><circle cx="12" cy="9" r="2.4" fill="#f2c24b"/>',
    lawn: '<rect x="2" y="13" width="20" height="8" rx="1.5" fill="#a9c77d"/><path d="M5 13l1-7 1 7M10 13l2-9 1 9M16 13l1-7 2 7" fill="#7ba24e"/>',
    path: '<path d="M8 2c6 5-4 9 0 20h9C12 13 21 9 15 2z" fill="#d8cdb6" stroke="#b39d84"/>',
    terrace: '<rect x="3" y="3" width="18" height="18" fill="#cdb9a2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18" stroke="#a58d72"/>',
    compost: '<path d="M3 7h18v14H3z" fill="#8a6a45"/><path d="M3 11h18M3 16h18" stroke="#5b412f" stroke-width="1.6"/><path d="M6 7c2-5 9-5 12 0z" fill="#6c9a45"/>',
    pond: '<ellipse cx="12" cy="13" rx="10" ry="7" fill="#7fb4bf"/><path d="M6 12q2-2 4 0t4 0M11 16q2-2 4 0" stroke="#e2f2f4" stroke-width="1.4" fill="none"/>',
    house: '<path d="M4 11h16v10H4z" fill="#ead9c3"/><path d="M2 12l10-9 10 9z" fill="#b1503a"/><path d="M10 21v-6h4v6z" fill="#6b4a34"/>',
    shed: '<path d="M5 9h14v12H5z" fill="#a67c52"/><path d="M3 10l9-5 9 5z" fill="#6b4a34"/><path d="M9 21v-8h6v8" stroke="#6b4a34" fill="none"/>',
    wall: '<path d="M2 7h20v12H2z" fill="#b5674f"/><path d="M2 11h20M2 15h20M8 7v4M16 7v4M12 11v4M5 11v4M19 11v4M8 15v4M16 15v4" stroke="#ecd9c9"/>',
    fence: '<path d="M3 6l2-2 2 2v15H3zM10 6l2-2 2 2v15h-4zM17 6l2-2 2 2v15h-4z" fill="#a67c52"/><path d="M2 10h20M2 17h20" stroke="#7d5a41" stroke-width="1.8"/>',
    hedge: '<path d="M2 21V11c0-3 3-4 4-2 0-4 5-4 6-1 1-3 6-3 6 1 2-2 4-1 4 2v10z" fill="#4c7a3d"/>',
    tree: '<path d="M11 13h2.5v9H11z" fill="#7d5a41"/><circle cx="12" cy="9" r="7.5" fill="#6a9a48"/>',
    mesh: '<path d="M3 4v18M21 4v18" stroke="#7d5a41" stroke-width="2"/><path d="M4 9l4-4 13 13M4 14l9-9 8 8M4 19L18 5l3 3M4 9l11 11M4 14l6 6M9 20L21 8M14 20l7-7" stroke="#6f7a80" stroke-width="1.1" fill="none"/>',
    fruitier: '<path d="M10.5 14h3v8h-3z" fill="#7d5a41"/><circle cx="12" cy="9" r="8" fill="#6a9a48"/><g fill="#cf3b35"><circle cx="8" cy="8" r="1.9"/><circle cx="14" cy="5.5" r="1.9"/><circle cx="15.5" cy="11.5" r="1.9"/><circle cx="10.5" cy="13" r="1.9"/></g>',
    conifer: '<path d="M11 17h2.5v5H11z" fill="#7d5a41"/><path d="M12 1l5 8h-2l4 5h-3l3 5H5l3-5H5l4-5H7z" fill="#35633f"/>',
};
function icon(kind) {
    const image = svg("svg", { viewBox: "0 0 24 24", width: 24, height: 24, "aria-hidden": "true" });
    image.innerHTML = ICONS[kind];      // from this file only
    return image;
}

/* The help above the plan says what comes next */

const press = isTouch ? "Touchez" : "Cliquez sur";

function startHelp() {
    const draw = () => {
        const { garden, tool } = state;
        const isLine = OBSTACLES[tool?.kind]?.width, isPoint = OBSTACLES[tool?.kind]?.radius;
        const text = tool ? (isPoint ? isTouch ? "Touchez l'endroit où se trouve le tronc." : "Cliquez là où se trouve le tronc."
            : isLine ? `Tirez d'un bout à l'autre, ou ${press.toLowerCase()} chaque angle puis une seconde fois le dernier.`
                : `Tirez un rectangle, ou ${press.toLowerCase()} chaque angle et finissez sur le premier.`)
            : !garden.outline ? isTouch ? "Bienvenue ! Posez un terrain, puis tirez ses coins." : "Commencez par le contour : glissez-le sur le plan, ou cliquez dessus pour le dessiner."
                : isTouch && state.selected === "outline" ? "Tirez les coins à la taille de votre jardin, puis OK."
                : !garden.zones.length ? "Ajoutez maintenant une planche, et ce qui fait de l'ombre : maison, haie, arbres."
                    : "";
        $("help").replaceChildren(...[el("span", null, text), tool && el("button", { type: "button", onclick: () => setTool(null) }, "Annuler"),
            !tool && !garden.outline && el("button", { type: "button", onclick: plan.ground }, "Créer mon jardin"),
            !tool && !garden.outline && el("button", { type: "button", class: "second", onclick: showExample }, "Voir un exemple")].filter(Boolean));
        $("help").hidden = !text;
    };
    on("garden tool selection", draw);
}

function showExample() {
    change((garden) => Object.assign(garden, example()));
    plan.fit();
    select(null);
}

/* The garden in a file */

function startFile() {
    const show = menu($("menu-open"), $("menu"));
    $("garden-new").addEventListener("click", () => {
        select(null);
        setTool(null);
        change(() => { state.garden = structuredClone(NEW); });
        plan.fit();
        show(false);
        say("Nouveau jardin.", false, undo);
    });
    $("file-save").addEventListener("click", () => {
        const name = state.garden.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "jardin";
        const link = el("a", { href: URL.createObjectURL(new Blob([written()], { type: "application/json" })), download: `almanax-${name}.json` });
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 60000);
        show(false);
    });
    $("file-open").addEventListener("click", () => $("file").click());
    $("file").addEventListener("change", async () => {
        const [file] = $("file").files;
        $("file").value = "";       // so that the same one can be opened again
        if (!file) {
            return;
        }
        try {
            open(await file.text());
        } catch {
            return say("Ce fichier n'est pas un jardin d'Almanax.", true);
        }
        show(false);
        plan.fit();
        say("Jardin ouvert. La flèche Annuler rend le précédent.");
    });
}

/* The year that all the page shows */

function startYears() {
    on("garden year page", (detail) => {
        if (detail?.done === false) {
            return;
        }
        $("years").replaceChildren(...YEARS.map((index) => el("button", { type: "button", "aria-pressed": String(index === state.year), onclick: () => setYear(index) }, String(yearOf(index)))));
        $("turn-note").hidden = state.year === 0;
        $("turn-note").replaceChildren(isByHand() ? `${yearOf()} : rotation modifiée à la main. ` : `${yearOf()} : rotation proposée. Changez ce que vous voulez, elle devient la vôtre.`,
            isByHand() ? el("button", { type: "button", onclick: () => change(() => proposeAgain()) }, "Reproposer") : "");
    });
}

/* The compass */

function startCompass() {
    const dial = $("dial");
    const needle = svg("g", { class: "needle" },
        svg("path", { d: "M0 -30L7 0H-7z", class: "north" }), svg("path", { d: "M0 30L7 0H-7z", class: "south" }),
        [["N", 0], ["E", 90], ["S", 180], ["O", 270]].map(([letter, turn]) => svg("text", { "data-turn": turn, "text-anchor": "middle", "dominant-baseline": "central" }, letter)));
    const sun = svg("circle", { r: 5, class: "sun-dot" });
    dial.append(svg("circle", { r: 48, class: "disc" }), Array.from({ length: 24 }, (_, index) => svg("line", { y1: -48, y2: index % 6 ? -45 : -42, transform: `rotate(${index * 15})` }))
        .reduce((group, line) => { group.append(line); return group; }, svg("g", { class: "ticks" })), needle, sun);
    const draw = () => {
        const { heading } = state.garden;
        needle.firstChild.setAttribute("transform", `rotate(${-heading})`);
        needle.childNodes[1].setAttribute("transform", `rotate(${-heading})`);
        for (const text of needle.querySelectorAll("text")) {
            const turn = (Number(text.dataset.turn) - heading) * Math.PI / 180;
            text.setAttribute("x", 38 * Math.sin(turn));
            text.setAttribute("y", -38 * Math.cos(turn));
        }
        dial.querySelector(".ticks").setAttribute("transform", `rotate(${-heading})`);
        dial.setAttribute("aria-valuenow", heading);
        dial.setAttribute("aria-valuetext", `Le haut du plan regarde vers le ${pointOf(heading)}, ${heading} degrés`);
        $("heading").textContent = `Haut du plan : ${pointOf(heading)}, ${heading}°`;
        const now = state.view === "live" && state.months ? sunAt(state.months[plan.liveMonth() - 1], state.minute) : null;
        sun.style.display = now ? "" : "none";
        if (now) {
            const turn = (now.direction - heading) * Math.PI / 180;
            sun.setAttribute("cx", 48 * Math.sin(turn));
            sun.setAttribute("cy", -48 * Math.cos(turn));
        }
    };
    on("garden view sun", draw);
    dial.addEventListener("pointerdown", (down) => {
        const box = dial.getBoundingClientRect();
        const angle = (event) => Math.atan2(event.clientX - box.left - box.width / 2, box.top + box.height / 2 - event.clientY) * 180 / Math.PI;
        const [from, first] = [state.garden.heading, angle(down)];
        dial.setPointerCapture(down.pointerId);
        const move = (event) => {
            const heading = from - (angle(event) - first);
            // It holds a little on the four directions
            const near = Math.round(heading / 90) * 90;
            shade.turnTo(Math.abs(heading - near) < 3 && !event.altKey ? near : heading);
        };
        const stop = () => {
            dial.removeEventListener("pointermove", move);
            dial.removeEventListener("pointerup", stop);
            dial.removeEventListener("pointercancel", stop);
            commit();
        };
        dial.addEventListener("pointermove", move);
        dial.addEventListener("pointerup", stop);
        dial.addEventListener("pointercancel", stop);
    });
    const turnBy = (degrees) => { shade.turnTo(state.garden.heading + degrees); commit(); };
    dial.addEventListener("keydown", (event) => {
        const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageUp: 15, PageDown: -15 }[event.key];
        if (step) {
            event.preventDefault();
            turnBy(step);
        }
    });
    dial.addEventListener("dblclick", () => turnBy(-state.garden.heading));
}

/* Under the plan: what is shown, and the time */

function startViews() {
    let playing = null;
    const stop = () => { cancelAnimationFrame(playing); playing = null; $("play").textContent = "▶"; $("play").setAttribute("aria-label", "Faire défiler la journée"); };
    for (const button of document.querySelectorAll("[data-view]")) {
        button.addEventListener("click", () => { stop(); show({ view: button.dataset.view }); });
    }
    $("minute").addEventListener("input", () => { stop(); show({ minute: Number($("minute").value) }); });
    $("play").addEventListener("click", () => {
        if (playing) {
            return stop();
        }
        const { sunrise, sunset } = state.months[plan.liveMonth() - 1];
        let before = performance.now(), minute = state.minute >= sunset || state.minute < sunrise ? sunrise : state.minute;
        $("play").textContent = "⏸";
        $("play").setAttribute("aria-label", "Arrêter");
        const next = (now) => {
            minute += (now - before) * 0.09;        // a summer day in ten seconds
            before = now;
            if (minute >= sunset) {
                minute = sunrise;
            }
            show({ minute: Math.round(minute) });
            playing = requestAnimationFrame(next);
        };
        playing = requestAnimationFrame(next);
    });
    const draw = () => {
        document.querySelectorAll("[data-view]").forEach((each) => each.setAttribute("aria-pressed", String(each.dataset.view === state.view)));
        $("time").hidden = state.view !== "live";
        const { sunrise, sunset } = state.months[plan.liveMonth() - 1];
        Object.assign($("minute"), { min: Math.floor(sunrise / 10) * 10, max: Math.ceil(sunset / 10) * 10 });
        $("minute").value = state.minute;
        $("clock").textContent = `15 ${MONTHS[plan.liveMonth() - 1]}, ${clock(state.minute)}`;
        $("daylight").textContent = `Lever ${clock(sunrise)}, coucher ${clock(sunset)}`;
    };
    on("view sun", draw);
    $("zoom-in").addEventListener("click", () => plan.zoom(1.4));
    $("zoom-out").addEventListener("click", () => plan.zoom(1 / 1.4));
    $("fit").addEventListener("click", plan.fit);
}

async function start() {
    startBar();
    startHelp();
    startYears();
    startCompass();
    try {
        await Promise.all([loadCrops(), shade.start(), keeping.load()]);
        load();
    } catch (error) {
        return say(error.message, true);
    }
    startTools();
    startFile();
    sheets.start();
    plan.start($("stage"));
    startViews();
    panel.start($("panel"));
    calendar.start($("calendar"));
    harvest.start($("harvest"));
    keeping.start($("keeping"));
    plan.fit();
    emit("garden", { done: true });
    emit("view");
    document.body.dataset.ready = "1";
}

start();
