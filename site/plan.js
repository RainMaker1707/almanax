/* The plan: drawing the garden, moving what is on it, and showing its sun. In SVG, in metres. */

import { planting } from "./crops.js";
import { el, isTouch, number, say, svg } from "./dom.js";
import { areaOf, boxOf, contains, distance, middleOf, round, turned } from "./geo.js";
import { cropsOf } from "./rotation.js";
import { change, commit, newId, OBSTACLES, on, revert, select, selected, setTool, state, touch, undo, ZONES } from "./state.js";
import { classOf, FULL, HALF, shadowPath, sunAt, THROUGH, valuesOf, within } from "./sun.js";

const COLOURS = { sun: [255, 196, 40], half: [111, 160, 96], shade: [44, 66, 104] };
const view = { scale: 20, x: 0, y: 0 };         // pixels for a metre, and where the middle of the plan is on the screen
const CLOSE = isTouch ? 22 : 11;                // pixels: how close to a point is on it

let root, worlds, sheets = {}, layers = {}, drawing = null;

export function start(host) {
    root = el("div", { id: "plan", tabindex: "0", role: "application", "aria-label": "Plan du jardin" });
    worlds = [0, 1, 2].map(() => svg("g", { class: "world" }));
    layers = Object.fromEntries(["lawn", "floor", "zones", "obstacles", "labels", "handles", "draft"].map((name) => [name, svg("g", { id: `layer-${name}` })]));
    sheets = Object.fromEntries(["sun", "light"].map((name) => [name, el("canvas", { id: `layer-${name}`, hidden: true })]));
    for (const name of ["labels", "draft"]) {
        layers[name].classList.add("through");
    }
    // Sheets one over the other: the browser paints a whole one again when anything in it moves. The plants, by hundreds, have theirs
    worlds[0].append(layers.lawn, layers.floor);
    worlds[1].append(layers.zones);
    worlds[2].append(layers.obstacles, layers.labels, layers.handles, layers.draft);
    root.append(svg("svg", null, patterns(), worlds[0]), sheets.sun, svg("svg", null, worlds[1]), sheets.light, svg("svg", null, worlds[2]));
    host.prepend(root);
    root.addEventListener("pointerdown", press);
    root.addEventListener("pointermove", hover);
    root.addEventListener("pointermove", pinching);
    for (const name of ["pointerup", "pointercancel"]) {
        window.addEventListener(name, ({ pointerId }) => fingers.delete(pointerId));
    }
    root.addEventListener("dblclick", removePoint);
    // A tap that opens the sheet would click on what comes under the finger. Only the points need clicks, to be removed by two taps
    root.addEventListener("touchstart", (event) => event.target.closest("[data-handle=point]") || event.preventDefault(), { passive: false });
    root.addEventListener("wheel", (event) => {
        event.preventDefault();
        zoom(Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.0015)), onScreen(event));
    }, { passive: false });
    window.addEventListener("keydown", key);
    new ResizeObserver(resized).observe(root);
    on("garden selection year", draw);
    on("tool", () => { drawing = null; draw(); });
    on("sun view", drawSun);
}

function patterns() {
    const tile = (id, size, ...content) => svg("pattern", { id, width: size, height: size, patternUnits: "userSpaceOnUse" }, content);
    const plain = (size, colour) => svg("rect", { width: size, height: size, fill: colour });
    const strokes = (path, colour, width) => svg("path", { d: path, stroke: colour, "stroke-width": width, fill: "none", "stroke-linecap": "round" });
    const dots = (list, colour) => list.map(([cx, cy, r]) => svg("circle", { cx, cy, r, fill: colour }));
    return svg("defs", null,
        tile("fill-lawn", 1.2, plain(1.2, "#a9c77d"), strokes("M.2 .5l.05-.16M.3 .5l-.02-.2M.8 1l.05-.16M.9 1l-.02-.2M.75 .3l.04-.12", "#8fb163", 0.035)),
        tile("fill-soil", 0.3, plain(0.3, "#7d5a41"), strokes("M0 .08h.3", "#6b4a34", 0.05), dots([[0.08, 0.2, 0.014], [0.22, 0.17, 0.012]], "#a07c5e")),
        tile("fill-path", 0.6, plain(0.6, "#d8cdb6"), dots([[0.1, 0.12, 0.05], [0.4, 0.2, 0.06], [0.22, 0.42, 0.055], [0.52, 0.5, 0.04]], "#c1b397")),
        tile("fill-terrace", 0.6, plain(0.6, "#cdb9a2"), strokes("M0 0h.6M0 0v.6", "#b39d84", 0.03)),
        tile("fill-glass", 0.8, plain(0.8, "#86684f"), svg("rect", { width: 0.8, height: 0.8, fill: "#d6ecec", opacity: 0.5 }), strokes("M0 0h.8M0 0v.8", "#f5fbfa", 0.06)),
        tile("fill-compost", 0.3, plain(0.3, "#5b412f"), strokes("M.05 .08l.08 .04M.2 .2l.06-.05M.08 .25l.05-.03", "#9a7a4d", 0.025)),
        tile("fill-pond", 0.9, plain(0.9, "#7fb4bf"), strokes("M.1 .3q.1-.08 .2 0t.2 0M.45 .7q.1-.08 .2 0t.2 0", "#b5dadf", 0.035)));
}

const FILLS = { bed: "soil", greenhouse: "glass", orchard: "soil", herbs: "soil", flowers: "soil", lawn: "lawn", path: "path", terrace: "terrace", compost: "compost", pond: "pond" };

/* Where things are on the screen */

function onScreen(event) {
    const box = root.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
}
const toPoint = ([x, y]) => [(x - view.x) / view.scale, (view.y - y) / view.scale];
const pointOf = (event) => toPoint(onScreen(event));
const size = () => { const { width, height } = root.getBoundingClientRect(); return [width || 800, height || 600]; };
const path = (points, closed = true) => points.map(([x, y], index) => `${index ? "L" : "M"}${x.toFixed(3)} ${(-y).toFixed(3)}`).join("") + (closed ? "Z" : "");

export function fit() {
    const { garden } = state;
    const points = [...(garden.outline ?? []), ...garden.obstacles.flatMap((each) => each.points), ...garden.zones.flatMap((each) => each.points)];
    const box = points.length ? boxOf(points, 3) : { left: -20, right: 20, bottom: -15, top: 15 };
    const [width, height] = size();
    // Room for what floats above and under the plan
    view.scale = Math.max(2, Math.min(80, width / (box.right - box.left), (height - Math.min(150, height * 0.28)) / (box.top - box.bottom)));
    view.x = width / 2 - (box.left + box.right) / 2 * view.scale;
    view.y = height / 2 - 10 + (box.bottom + box.top) / 2 * view.scale;
    moved();
}

export function zoom(factor, [x, y] = size().map((value) => value / 2)) {
    const scale = Math.max(1.5, Math.min(200, view.scale * factor));
    view.x = x - (x - view.x) * scale / view.scale;
    view.y = y - (y - view.y) * scale / view.scale;
    view.scale = scale;
    moved();
}

function moved() {
    draw();
    drawLight();
}

let extent = null;      // the size of the plan on the screen

/** The middle stays in the middle, and what is selected in sight: on a phone, a sheet opens under the plan. */
function resized() {
    const { width, height } = root.getBoundingClientRect();
    if (!width || !height) {
        return;     // another page is shown
    }
    if (extent) {
        view.x += (width - extent.width) / 2;
        view.y += (height - extent.height) / 2;
        const shape = selected();
        if (shape) {
            const [x, y] = middleOf(shape.points), [left, top] = [view.x + x * view.scale, view.y - y * view.scale];
            view.x += Math.max(50 - left, Math.min(width - 50 - left, 0));
            view.y += Math.max(50 - top, Math.min(height - 60 - top, 0));
        }
        moved();
    }
    extent = { width, height };
}

/* Drawing */

/** Without touching what is already so: the browser would paint it again. */
const set = (element, attributes) => Object.entries(attributes).forEach(([name, value]) => element.getAttribute(name) !== String(value) && element.setAttribute(name, value));

const made = new Map();          // for each layer, what its elements were made from

/** Fill a layer with one element for each [what it is made from, how to make it]. Only those that changed are made again. */
function fill(layer, parts) {
    const before = made.get(layer) ?? [];
    const keys = parts.map(([key]) => key);
    made.set(layer, keys);
    if (before.length !== keys.length) {
        return layer.replaceChildren(...parts.map(([, make]) => make()));
    }
    parts.forEach(([key, make], index) => key !== before[index] && layer.children[index].replaceWith(make()));
}

function draw() {
    const { garden } = state;
    worlds.forEach((world) => set(world, { transform: `translate(${view.x} ${view.y}) scale(${view.scale})` }));
    root.classList.toggle("drawing", Boolean(state.tool));
    Object.values(sheets).forEach(lay);
    const isSelected = (id) => (state.selected === id ? "selected" : "");
    fill(layers.lawn, garden.outline ? [[JSON.stringify([garden.outline, isSelected("outline")]), () => svg("path", {
        d: path(garden.outline), class: `outline ${isSelected("outline")}`, "data-id": "outline", fill: "url(#fill-lawn)" })]] : []);
    const drawZone = (zone) => {
        const now = { ...zone, crops: cropsOf(zone) }, look = `zone ${isSelected(zone.id)} ${state.over === zone.id ? "over" : ""}`;
        return [JSON.stringify([now, look]), () => svg("g", { "data-id": zone.id, class: look },
            svg("path", { d: path(zone.points), fill: `url(#fill-${FILLS[zone.kind] ?? "soil"})` }),
            planting(now).flatMap(({ crop, places, size: side }) => places.map(([x, y]) =>
                svg("use", { href: `#crop-${crop.id}`, x: x - side / 2, y: -y - side / 2, width: side, height: side }))))];
    };
    // The colours of the sun lie on lawns and paths, but not on what grows: there, the label tells it
    fill(layers.floor, garden.zones.filter(({ kind }) => !ZONES[kind].grows).map(drawZone));
    fill(layers.zones, garden.zones.filter(({ kind }) => ZONES[kind].grows).map(drawZone));
    fill(layers.obstacles, garden.obstacles.map((each) => [JSON.stringify([each, isSelected(each.id)]),
        () => svg("g", { "data-id": each.id, class: `obstacle ${each.kind} ${isSelected(each.id)}` }, obstacle(each))]));
    drawLabels();
    drawHandles();
    drawDraft();
}

function obstacle({ kind, points, radius, width, crop }) {
    if (radius) {
        const [x, y] = [points[0][0], -points[0][1]];
        const edge = Array.from({ length: 24 }, (_, index) => {
            const [turn, away] = [index * Math.PI / 12, radius * (kind === "conifer" ? (index % 2 ? 0.72 : 1) : index % 2 ? 0.9 : 1)];
            return [x + Math.cos(turn) * away, -(y + Math.sin(turn) * away)];
        });
        return [svg("path", { d: path(edge) }), svg("circle", { cx: x, cy: y, r: Math.min(0.25, radius / 5), class: "trunk" }),
            crop && svg("use", { href: `#crop-${crop}`, x: x - radius * 0.45, y: y - radius * 0.45, width: radius * 0.9, height: radius * 0.9 })].filter(Boolean);
    }
    if (width) {
        return [svg("path", { d: path(points, false), class: "wide", "stroke-width": Math.max(width, 0.15) }), svg("path", { d: path(points, false), class: "grab" })];
    }
    const [x, y] = middleOf(points);
    return [svg("path", { d: path(points) }), kind === "house" ? svg("path", { class: "ridge", d: points.map(([a, b]) => `M${a} ${-b}L${x} ${-y}`).join("") }) : null];
}

const MARKS = { sun: "☀", half: "⛅", shade: "☁" };

function drawLabels() {
    const { garden, grid } = state;
    const text = (x, y, side, ...lines) => [JSON.stringify([x, y, side, lines, view.scale]), () => svg("text", { x, y: -y, "font-size": 12.5 / view.scale, "stroke-width": 3.5 / view.scale },
        lines.map((line, index) => svg("tspan", { x, dy: index ? "1.2em" : side ? "-0.45em" : `${-0.6 * (lines.length - 1) + 0.35}em` }, line)))];
    fill(layers.labels, garden.zones.flatMap((zone) => {
        const box = boxOf(zone.points);
        const [wide, high] = [(box.right - box.left) * view.scale, (box.top - box.bottom) * view.scale];
        if (Math.max(wide, high) < 60) {
            return [];
        }
        const light = grid && ZONES[zone.kind].grows ? within(grid, zone.points, "season") : null;
        const lines = [zone.name, ...(light ? [`${MARKS[classOf(light.hours)]} ${number(light.hours)} h`] : [])];
        const [x, y] = middleOf(zone.points);
        // Beside a bed rather than over its plants
        return [ZONES[zone.kind].grows ? text(x, box.top, true, lines.join("  ")) : text(x, y, false, ...lines)];
    }));
}

function drawHandles() {
    const handles = [];
    const shape = state.selected === "outline" ? { points: state.garden.outline } : selected();
    const dot = (point, name, index, radius = 6) => {
        const [cx, cy] = [point[0], -point[1]];
        handles.push(svg("circle", { cx, cy, r: (isTouch ? 22 : 13) / view.scale, class: "reach", "data-handle": name, "data-index": index }),
            svg("circle", { cx, cy, r: radius / view.scale, class: `handle ${name}` }));
    };
    if (shape?.points && !state.tool) {
        const { points, radius, width } = shape;
        if (radius) {
            dot([points[0][0] + radius, points[0][1]], "radius", 0);
        } else {
            // Under a finger, the handles of a small bed would cover it: it couldn't be moved any more. They come when it is larger
            const box = boxOf(points);
            const sides = [box.right - box.left, box.top - box.bottom].map((side) => side * view.scale);
            const hasPoints = !isTouch || Math.max(...sides) > 100;
            const least = !isTouch ? 40 : width || Math.min(...sides) > 90 ? 130 : Infinity;
            points.forEach((point, index) => {
                const next = points[index + 1] ?? (width ? null : points[0]);
                if (next && distance(point, next) * view.scale > least) {
                    dot([(point[0] + next[0]) / 2, (point[1] + next[1]) / 2], "middle", index, 4);
                }
            });
            if (hasPoints) {
                points.forEach((point, index) => dot(point, "point", index));
            }
            if (shape.id) {
                const [x, top] = [middleOf(points)[0], boxOf(points).top];
                handles.push(svg("line", { x1: x, y1: -top, x2: x, y2: -top - 26 / view.scale }));
                dot([x, top + 26 / view.scale], "turn", 0);
            }
        }
    }
    layers.handles.replaceChildren(...handles);
}

function drawDraft() {
    const parts = [];
    if (drawing) {
        const { points, next, isLine } = drawing;
        const all = next ? [...points, next] : points;
        parts.push(svg("path", { d: path(all, !isLine && all.length > 2), class: isLine ? "draft line" : "draft" }));
        points.forEach(([x, y], index) => parts.push(svg("circle", { cx: x, cy: -y, r: (index ? 4 : 6) / view.scale, class: "handle point" })));
        const measured = drawing.box ? [[all[0], all[1]], [all[1], all[2]]] : next && points.length ? [[points.at(-1), next]] : [];
        for (const [a, b] of measured) {
            if (distance(a, b) > 0.05) {
                parts.push(svg("text", { x: (a[0] + b[0]) / 2, y: -(a[1] + b[1]) / 2, dy: "-0.5em", "font-size": 13 / view.scale, "stroke-width": 3.5 / view.scale }, `${number(distance(a, b))} m`));
            }
        }
    }
    layers.draft.replaceChildren(...parts);
}

/* The sun on the plan */

const boxes = new Map();        // for each canvas, the part of the plan it covers

/** Where a canvas goes on the screen, at the place and the scale of the plan. */
function lay(canvas) {
    const box = boxes.get(canvas);
    if (box) {
        const [wide, high] = [(box.right - box.left) / canvas.width, (box.top - box.bottom) / canvas.height].map((size) => size * view.scale);
        canvas.style.transform = `translate(${view.x + box.left * view.scale}px, ${view.y - box.top * view.scale}px) scale(${wide}, ${high})`;
    }
}

/** Show a canvas over a box of the plan, with so many pixels. */
function sheet(canvas, box, width, height) {
    if (canvas.width !== width || canvas.height !== height) {
        [canvas.width, canvas.height] = [width, height];
    }
    boxes.set(canvas, box);
    canvas.hidden = false;
    lay(canvas);
    return canvas;
}

const PAINT = Object.fromEntries(Object.entries(COLOURS).map(([name, [red, green, blue]]) => [name, (185 << 24 | blue << 16 | green << 8 | red) >>> 0]));

/** Where each pixel of a line falls between the points: the one before, and how far from it. */
function between(points, finer) {
    const count = points * finer;
    const [before, part] = [new Uint16Array(count), new Float32Array(count)];
    for (let index = 0; index < count; index++) {
        const at = Math.max(0, Math.min(points - 1, (index + 0.5) / finer - 0.5));
        before[index] = Math.min(Math.max(0, points - 2), Math.floor(at));
        part[index] = at - before[index];
    }
    return { count, before, part };
}

function drawSun() {
    drawLabels();
    drawLight();
    const { grid, garden, view: shown, period } = state;
    if (shown !== "sun" || !grid || !garden.outline) {
        sheets.sun.hidden = true;
        return;
    }
    const { columns, rows, under, step } = grid;
    const values = valuesOf(grid, period);
    // Between the points, so that the zones have round edges. What is under a building doesn't count
    const finer = Math.max(1, Math.min(8, Math.floor(420 / Math.max(columns, rows))));
    const [across, up] = [between(columns, finer), between(rows, finer)];
    const box = { left: grid.box.left, right: grid.box.left + columns * step, bottom: grid.box.bottom, top: grid.box.bottom + rows * step };
    const canvas = sheet(sheets.sun, box, across.count, up.count);
    canvas.style.clipPath = `polygon(${garden.outline.map(([x, y]) => `${((x - box.left) / (box.right - box.left) * 100).toFixed(3)}% ${((box.top - y) / (box.top - box.bottom) * 100).toFixed(3)}%`).join(", ")})`;
    const context = canvas.getContext("2d");
    const image = context.createImageData(across.count, up.count);
    const pixels = new Uint32Array(image.data.buffer);
    const classes = Uint8Array.from(values, (hours, index) => (under[index] ? 0 : hours >= FULL ? 1 : hours >= HALF ? 2 : 3));
    const paints = [0, PAINT.sun, PAINT.half, PAINT.shade];
    const right = columns > 1 ? 1 : 0, above = rows > 1 ? columns : 0;
    for (let row = 0; row < up.count; row++) {
        const low = up.before[row] * columns, b = up.part[row];
        const start = (up.count - 1 - row) * across.count;
        for (let column = 0; column < across.count;) {
            const place = low + across.before[column];
            let end = column + 1;
            while (end < across.count && across.before[end] === across.before[column]) {
                end++;
            }
            const same = classes[place];
            if (same && same === classes[place + right] && same === classes[place + above] && same === classes[place + above + right]) {
                pixels.fill(paints[same], start + column, start + end);     // the four points agree, and all that is between
                column = end;
                continue;
            }
            const [one, two, three, four] = [place, place + right, place + above, place + above + right].map((index) => (classes[index] ? 1 : 0));
            for (; column < end; column++) {
                const a = across.part[column];
                const [p, q, r, t] = [one * (1 - a) * (1 - b), two * a * (1 - b), three * (1 - a) * b, four * a * b];
                const weight = p + q + r + t;
                if (weight > 0.01) {
                    const hours = (p * values[place] + q * values[place + right] + r * values[place + above] + t * values[place + above + right]) / weight;
                    pixels[start + column] = hours >= FULL ? PAINT.sun : hours >= HALF ? PAINT.half : PAINT.shade;
                }
            }
        }
    }
    context.putImageData(image, 0, 0);
}

/** The month that the live shadows show: the season has none, so June, when the sun is highest. */
export const liveMonth = () => (state.period === "season" ? 6 : state.period);

function drawLight() {
    const { solids, months, view: shown, garden, minute } = state;
    if (shown !== "live" || !solids || !months) {
        sheets.light.hidden = true;
        return;
    }
    const month = liveMonth();
    const sun = sunAt(months[month - 1], minute);
    const box = garden.outline ? boxOf(garden.outline, 12) : { left: -30, right: 30, bottom: -30, top: 30 };
    const [width, height] = [box.right - box.left, box.top - box.bottom];
    const scale = Math.min(view.scale * devicePixelRatio, 2048 / Math.max(width, height));        // as fine as the screen
    const canvas = sheet(sheets.light, box, Math.ceil(width * scale), Math.ceil(height * scale));
    const context = canvas.getContext("2d");
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (!sun) {
        context.fillStyle = "rgb(20 28 56 / 0.6)";
        return context.fillRect(0, 0, canvas.width, canvas.height);
    }
    context.setTransform(scale, 0, 0, -scale, -box.left * scale, box.top * scale);
    const [way, long] = [(sun.direction - garden.heading) * Math.PI / 180, 1 / Math.tan(sun.height * Math.PI / 180)];
    const [leaves, walls] = [new Path2D(), new Path2D()];
    for (const solid of solids) {
        (solid.isTree ? leaves : walls).addPath(shadowPath(solid, -Math.sin(way) * long, -Math.cos(way) * long));
    }
    context.fillStyle = `rgb(20 28 60 / ${0.59 * (1 - THROUGH[month - 1])})`;
    context.fill(leaves);
    context.globalCompositeOperation = "destination-out";       // under both, only the shade of the wall
    context.fillStyle = "#000";
    context.fill(walls);
    context.globalCompositeOperation = "source-over";
    context.fillStyle = "rgb(20 28 60 / 0.59)";
    context.fill(walls);
}

/* Drawing and moving with the pointer */

function snapped(point, free, others) {
    if (free) {
        return point;
    }
    return point.map((value, axis) => {
        const near = others.map((other) => other[axis]).filter((other) => Math.abs(other - value) * view.scale < 7);
        return near.length ? near.reduce((best, each) => (Math.abs(each - value) < Math.abs(best - value) ? each : best)) : round(value, 0.1);
    });
}

const allPoints = (but) => [...(state.garden.outline ?? []), ...[...state.garden.zones, ...state.garden.obstacles].filter(({ id }) => id !== but).flatMap(({ points }) => points)];

let following = null;       // stops what a pointer is doing, as if it had been cancelled

/** Follow the pointer until it is released. move(event, hasMoved) */
function follow(event, move, end) {
    const start = [event.clientX, event.clientY], { pointerId } = event;
    let hasMoved = false;
    root.setPointerCapture(pointerId);
    const onMove = (next) => {
        if (next.pointerId !== pointerId) {
            return;
        }
        hasMoved ||= Math.hypot(next.clientX - start[0], next.clientY - start[1]) > (event.pointerType === "touch" ? 8 : 4);
        if (hasMoved) {
            move(next);
        }
    };
    const onEnd = (last) => {
        if (last.pointerId !== pointerId) {
            return;
        }
        following = null;
        root.removeEventListener("pointermove", onMove);
        root.removeEventListener("pointerup", onEnd);
        root.removeEventListener("pointercancel", onEnd);
        end?.(last, hasMoved);
    };
    following = () => onEnd({ type: "pointercancel", pointerId, clientX: start[0], clientY: start[1] });
    root.addEventListener("pointermove", onMove);
    root.addEventListener("pointerup", onEnd);
    root.addEventListener("pointercancel", onEnd);
}

const fingers = new Map();      // where each finger is on the plan

/** Two fingers move the plan and change its scale, whatever the first one had begun. */
function pinch(event) {
    if (event.pointerType !== "touch") {
        return false;
    }
    fingers.set(event.pointerId, onScreen(event));
    if (fingers.size === 2) {
        following?.();
    }
    return fingers.size > 1;
}

function pinching(event) {
    if (!fingers.has(event.pointerId)) {
        return;
    }
    const measure = () => { const [a, b] = fingers.values(); return { middle: middleOf([a, b]), apart: Math.max(20, distance(a, b)) }; };
    const isPair = fingers.size === 2;
    const old = isPair && measure();
    fingers.set(event.pointerId, onScreen(event));
    if (isPair) {
        const now = measure();
        view.x += now.middle[0] - old.middle[0];
        view.y += now.middle[1] - old.middle[1];
        zoom(now.apart / old.apart, now.middle);
    }
}

function pan(event, tapped) {
    const [x, y] = [view.x - event.clientX, view.y - event.clientY];
    root.classList.add("panning");
    follow(event, (next) => {
        [view.x, view.y] = [x + next.clientX, y + next.clientY];
        draw();
    }, ({ type }, hasMoved) => {
        root.classList.remove("panning");
        if (!hasMoved && type === "pointerup") {
            tapped?.();
        }
    });
}

function press(event) {
    root.focus({ preventScroll: true });
    if (pinch(event)) {
        return;
    }
    if (event.button === 1) {
        event.preventDefault();
        return pan(event);
    }
    if (event.button) {
        return;
    }
    if (state.tool) {
        return sketch(event);
    }
    const handle = event.target.closest("[data-handle]");
    if (handle) {
        return pull(event, handle.dataset.handle, Number(handle.dataset.index));
    }
    const id = event.target.closest("[data-id]")?.dataset.id;
    // A finger that moves the plan passes over beds: it only takes the one that is already selected
    if (!id || ((id === "outline" || event.pointerType === "touch") && state.selected !== id)) {
        return pan(event, () => select(id ?? null));
    }
    select(id);
    // The garden takes all that is in it
    const moving = id === "outline" ? [{ points: state.garden.outline, isOutline: true }, ...state.garden.zones, ...state.garden.obstacles] : [selected()];
    const before = moving.map(({ points }) => points);
    const [from, others] = [pointOf(event), id === "outline" ? [] : allPoints(id)];
    follow(event, (next) => {
        const to = pointOf(next);
        const first = before[0][0];
        const goal = snapped([first[0] + to[0] - from[0], first[1] + to[1] - from[1]], next.altKey, others);
        moving.forEach((shape, index) => {
            shape.points = before[index].map(([x, y]) => [x + goal[0] - first[0], y + goal[1] - first[1]]);
            if (shape.isOutline) {
                state.garden.outline = shape.points;
            }
        });
        touch();
    }, finish);
}

/** Pull a handle of what is selected. */
function pull(event, name, index) {
    const isOutline = state.selected === "outline";
    const shape = isOutline ? { points: state.garden.outline } : selected();
    const put = (points) => {
        shape.points = points;
        if (isOutline) {
            state.garden.outline = points;
        }
        touch();
    };
    const before = shape.points;
    const middle = middleOf(before);
    const others = allPoints(isOutline ? null : shape.id);
    follow(event, (next) => {
        const point = pointOf(next);
        if (name === "radius") {
            shape.radius = Math.max(0.3, round(distance(before[0], point), 0.1));
            touch();
        } else if (name === "turn") {
            const angle = Math.atan2(point[0] - middle[0], point[1] - middle[1]) * 180 / Math.PI;
            put(turned(before, middle, -(next.altKey ? angle : Math.round(angle / 5) * 5)));
        } else {
            const goal = snapped(point, next.altKey, [...others, ...before.filter((_, each) => name === "middle" || each !== index)]);
            put(name === "middle" ? [...before.slice(0, index + 1), goal, ...before.slice(index + 1)] : before.map((each, at) => (at === index ? goal : each)));
        }
    }, finish);
}

function finish({ type }, hasMoved) {
    if (type === "pointercancel") {
        revert();
    } else if (hasMoved) {
        commit();
    }
}

function removePoint(event) {
    const handle = event.target.closest("[data-handle=point]");
    const isOutline = state.selected === "outline";
    const shape = isOutline ? { points: state.garden.outline } : selected();
    if (!handle || !shape || shape.points.length <= (shape.width ? 2 : 3)) {
        return;
    }
    const points = shape.points.filter((_, index) => index !== Number(handle.dataset.index));
    shape.points = points;
    if (isOutline) {
        state.garden.outline = points;
    }
    commit();
}

/* Drawing something new: press and pull for a rectangle, or press at each corner */

function sketch(event) {
    const { group, kind } = state.tool;
    const model = group === "obstacles" ? OBSTACLES[kind] : null;
    const isLine = Boolean(model?.width);
    const at = (next) => snapped(pointOf(next), next.altKey, [...allPoints(), ...(drawing?.points ?? [])]);
    const start = at(event);
    if (model?.radius) {
        return follow(event, () => {}, (last) => last.type === "pointerup" && create([at(last)]));
    }
    drawing ??= { points: [], isLine };
    const first = drawing.points.length === 0;
    follow(event, (next) => {
        const end = at(next);
        if (first && !isLine) {
            Object.assign(drawing, { box: true, points: [start, [end[0], start[1]], end, [start[0], end[1]]], next: null });
        } else {
            Object.assign(drawing, first ? { points: [start], next: end } : { next: end });
        }
        drawDraft();
    }, (last, hasMoved) => {
        if (last.type === "pointercancel" || !drawing) {
            drawing = first || !drawing ? null : { ...drawing, next: null };       // the corners that are done stay
            return drawDraft();
        }
        if (first && hasMoved) {
            const points = drawing.box ? drawing.points : [start, at(last)];
            return create(points);
        }
        const point = at(last);
        const near = (other) => other && distance(pointOf(last), other) * view.scale < CLOSE;
        const enough = drawing.points.length >= (isLine ? 2 : 3);
        if (enough && (near(drawing.points.at(-1)) || (!isLine && near(drawing.points[0])))) {
            return create(drawing.points);
        }
        if (!near(drawing.points.at(-1))) {
            drawing.points.push(point);
        }
        drawDraft();
    });
}

function hover(event) {
    if (drawing && !drawing.box && !event.buttons) {
        drawing.next = snapped(pointOf(event), event.altKey, [...allPoints(), ...drawing.points]);
        drawDraft();
    }
}

function create(points) {
    const { group, kind } = state.tool;
    const isLine = drawing?.isLine;
    drawing = null;
    const box = boxOf(points);
    const isPoint = points.length === 1;
    if (!isPoint && (isLine ? distance(points[0], points.at(-1)) < 0.2 && points.length < 3 : areaOf(points) < 0.05 || box.right - box.left < 0.1)) {
        return drawDraft();     // a slip of the hand
    }
    if (group === "outline") {
        state.garden.outline = points;
        commit();
        setTool(null);
        return select("outline");
    }
    add(group, kind, points);
}

function add(group, kind, points) {
    const { garden } = state;
    const id = newId();
    if (group === "zones") {
        const same = garden.zones.filter((zone) => zone.kind === kind).length;
        garden.zones.push({ id, kind, name: `${ZONES[kind].label}${kind === "bed" || same ? ` ${same + 1}` : ""}`, points, crops: [] });
    } else {
        const { height, radius, width, crop } = OBSTACLES[kind];
        garden.obstacles.push({ id, kind, points, height, ...(radius && { radius }), ...(width && { width }), ...(crop && { crop }) });
    }
    commit();
    setTool(null);
    select(id);
}

/** Something of the usual size, dropped at a place of the screen. */
export function drop(group, kind, clientX, clientY) {
    const event = { clientX, clientY };
    if (!isOnPlan(clientX, clientY)) {
        return;
    }
    const [x, y] = pointOf(event).map((value) => round(value, 0.1));
    if (group === "outline") {
        state.garden.outline = [[x - 6, y - 5], [x + 6, y - 5], [x + 6, y + 5], [x - 6, y + 5]];
        commit();
        setTool(null);
        return select("outline");
    }
    const model = (group === "zones" ? ZONES : OBSTACLES)[kind];
    if (model.radius) {
        return add(group, kind, [[x, y]]);
    }
    const [wide, high] = (model.side ?? [model.long, 0]).map((side) => side / 2);
    add(group, kind, high ? [[x - wide, y - high], [x + wide, y - high], [x + wide, y + high], [x - wide, y + high]] : [[x - wide, y], [x + wide, y]]);
}

/** A first ground, to be pulled to its size. As high as the screen is. */
export function ground() {
    const [width, height] = size(), [x, y] = width > height ? [6, 5] : [5, 6];
    state.garden.outline = [[-x, -y], [x, -y], [x, y], [-x, y]];
    commit();
    fit();
    select("outline");
}

/** Something of the usual size, in the middle of what the screen shows, beside what is already there. */
export function place(group, kind) {
    const { garden } = state, model = (group === "zones" ? ZONES : OBSTACLES)[kind];
    const [width, height] = size(), [x, y] = toPoint([width / 2, height / 2]);
    const [wide, high] = model.radius ? [model.radius, model.radius] : (model.side ?? [model.long, model.width]).map((side) => side / 2);
    const taken = [...garden.zones, ...garden.obstacles].filter((each) => each.kind !== "lawn").map(({ points, radius, width: thick }) => boxOf(points, radius ?? (thick ?? 0) / 2));
    const isFree = ([a, b]) => taken.every((box) => a + wide <= box.left || a - wide >= box.right || b + high <= box.bottom || b - high >= box.top)
        && (group !== "zones" || !garden.outline || [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([p, q]) => contains(garden.outline, [a + p * wide * 0.99, b + q * high * 0.99])));
    const middle = [x, y];
    const nearest = (box, step) => {
        let best = null;
        for (let up = box.bottom; up <= box.top; up += step) {
            for (let along = box.left; along <= box.right; along += step) {
                const spot = [along, up];
                if ((!best || distance(spot, middle) < distance(best, middle)) && isFree(spot)) {
                    best = spot;
                }
            }
        }
        return best;
    };
    const [left, top] = toPoint([40, 60]), [right, bottom] = toPoint([width - 40, height - 60]);
    // On the screen first, else somewhere in the garden, else over the others
    const [a, b] = (nearest({ left, right, top, bottom }, 12 / view.scale) ?? (garden.outline && nearest(boxOf(garden.outline), 0.25)) ?? middle).map((value) => round(value, 0.1));
    add(group, kind, model.radius ? [[a, b]] : model.width ? [[a - wide, b], [a + wide, b]] : [[a - wide, b - high], [a + wide, b - high], [a + wide, b + high], [a - wide, b + high]]);
    const side = Math.max(wide, high) * 2 * view.scale;
    if (side < 130) {
        zoom(130 / side, [view.x + a * view.scale, view.y - b * view.scale]);        // else its points would be too close to be pulled
    }
    const [along, up] = [view.x + a * view.scale, view.y - b * view.scale];
    if (along < 40 || along > width - 40 || up < 60 || up > height - 60) {
        [view.x, view.y] = [view.x + width / 2 - along, view.y + height / 2 - up];
        moved();
    }
}

export const isOnPlan = (x, y) => document.elementFromPoint(x, y)?.closest("#plan") === root;

/** The zone under a place of the screen where something can grow. */
export function zoneAt(clientX, clientY) {
    if (clientX === null || !isOnPlan(clientX, clientY)) {
        return null;
    }
    const point = pointOf({ clientX, clientY });
    return state.garden.zones.findLast((zone) => ZONES[zone.kind].grows && contains(zone.points, point)) ?? null;
}

export function light(zone) {
    if ((state.over ?? null) !== (zone?.id ?? null)) {
        state.over = zone?.id ?? null;
        draw();
    }
}

export function remove() {
    const { garden } = state;
    const name = state.selected === "outline" ? "contour du jardin" : selected()?.name ?? OBSTACLES[selected()?.kind]?.label.toLowerCase();
    if (!name) {
        return;
    }
    if (state.selected === "outline") {
        garden.outline = null;
    }
    garden.zones = garden.zones.filter(({ id }) => id !== state.selected);
    garden.obstacles = garden.obstacles.filter(({ id }) => id !== state.selected);
    select(null);
    commit();
    say(`Supprimé : ${name}.`, false, undo);
}

export function duplicate() {
    const shape = selected();
    if (shape) {
        const copy = { ...structuredClone(shape), id: newId(), points: shape.points.map(([x, y]) => [x + 0.6, y - 0.6]) };
        const list = state.garden.zones.includes(shape) ? "zones" : "obstacles";
        if (list === "zones") {
            copy.name = `${shape.name.replace(/ \d+$/, "")} ${state.garden.zones.filter(({ kind }) => kind === shape.kind).length + 1}`;
        }
        change((garden) => garden[list].push(copy));
        select(copy.id);
    }
}

function key(event) {
    if (event.target.closest("input, textarea, select") || document.body.dataset.page !== "plan") {
        return;
    }
    const steps = { ArrowLeft: [-0.1, 0], ArrowRight: [0.1, 0], ArrowUp: [0, 0.1], ArrowDown: [0, -0.1] };
    const shape = selected();
    if (event.key === "Escape") {
        drawing = null;
        setTool(null);
        select(null);
    } else if (event.key === "Enter" && drawing && event.target === root) {
        if (drawing.points.length >= (drawing.isLine ? 2 : 3)) {
            create(drawing.points);
        }
    } else if (event.key === "Backspace" && drawing) {
        drawing.points.pop();
        drawDraft();
    } else if ((event.key === "Delete" || event.key === "Backspace") && state.selected && event.target === root) {
        remove();
    } else if (event.key in steps && shape && event.target === root) {
        shape.points = shape.points.map(([x, y]) => [x + steps[event.key][0], y + steps[event.key][1]]);
        commit();
    } else {
        return;
    }
    event.preventDefault();
}
