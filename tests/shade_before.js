/* How the shade was calculated before December 2026: step by step along each ray. Only to compare: see measure_shade.py. */
(() => {
/* Three ways to say where something is.
 *
 * plan: [x, y] metres to the right and up, as the garden is drawn.
 * world: [east, north] metres. `heading` is the compass direction of the top of the plan.
 * drawing: SVG goes down, so a point of the plan is drawn at [x, -y]. */


function toWorld([x, y], heading) {
    const [cos, sin] = [Math.cos(heading * RAD), Math.sin(heading * RAD)];
    return [x * cos + y * sin, y * cos - x * sin];
}

const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const middleOf = (points) => [0, 1].map((axis) => (Math.min(...points.map((p) => p[axis])) + Math.max(...points.map((p) => p[axis]))) / 2);
const round = (value, step = 0.01) => Math.round(value / step) * step;

function boxOf(points, margin = 0) {
    const [xs, ys] = [0, 1].map((axis) => points.map((point) => point[axis]));
    return { left: Math.min(...xs) - margin, right: Math.max(...xs) + margin, bottom: Math.min(...ys) - margin, top: Math.max(...ys) + margin };
}

function areaOf(points) {
    return Math.abs(points.reduce((sum, [x, y], index) => {
        const [nextX, nextY] = points[(index + 1) % points.length];
        return sum + x * nextY - nextX * y;
    }, 0)) / 2;
}

function contains(points, [x, y]) {
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [a, b] = [points[i], points[j]];
        if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) {
            inside = !inside;
        }
    }
    return inside;
}

/** From a point to a segment, in metres. */
function distanceTo([x, y], [ax, ay], [bx, by]) {
    const [dx, dy] = [bx - ax, by - ay];
    const along = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(x - ax - along * dx, y - ay - along * dy);
}

function turned(points, [x, y], degrees) {
    const [cos, sin] = [Math.cos(degrees * RAD), Math.sin(degrees * RAD)];
    return points.map(([px, py]) => [x + (px - x) * cos - (py - y) * sin, y + (px - x) * sin + (py - y) * cos]);
}

const POINTS = ["nord", "nord-est", "est", "sud-est", "sud", "sud-ouest", "ouest", "nord-ouest"];
const compass = (degrees) => POINTS[Math.round((((degrees % 360) + 360) % 360) / 45) % 8];
/* Hours of sun in the garden, from the path of the sun (solarmap/sun.py) and the height of all that stands around.
 *
 * What makes shade is first drawn from above, as heights every 25 cm. From each point of the garden, one then looks at how
 * high the horizon is in each direction: the sun is seen when it is above. Trees with leaves are kept apart, because they
 * let some light through, and more of it in winter. The ground is taken as flat. */


const STEP = 0.25;              // metres between two heights
const REACH = 100;              // metres. Farther, only the last minutes of the day would change
const SIDE = 2 * (REACH + 20) / STEP;
const SHIFT = 4, WIDE = SIDE >> SHIFT;     // blocks of 16 heights, with the highest of each: to skip what is empty
const EYE = 0.2;                // metres above the ground, where young plants are
const TURN = 3;                 // degrees between two directions of the horizon
const EACH = 1 / 6;             // hours between two positions of the sun, as sky.py gives them
const RAD = Math.PI / 180;

const FULL = 6, HALF = 3;        // hours of sun in a day: the usual limits of gardeners
const SEASON = [4, 5, 6, 7, 8, 9];
const classOf = (hours) => (hours >= FULL ? "sun" : hours >= HALF ? "half" : "shade");

/** The part of the light that goes through a tree with leaves, for each month from January. */
const THROUGH = [0.65, 0.65, 0.6, 0.45, 0.2, 0.15, 0.15, 0.15, 0.2, 0.3, 0.55, 0.65];

class Heights {
    constructor([east, north]) {
        this.west = east - REACH - 20;
        this.south = north - REACH - 20;
        this.values = new Float32Array(SIDE * SIDE);
        this.blocks = new Float32Array(WIDE * WIDE);
        this.top = 0;
    }

    at(east, north) {
        const [column, row] = [Math.floor((east - this.west) / STEP), Math.floor((north - this.south) / STEP)];
        return column >= 0 && row >= 0 && column < SIDE && row < SIDE ? this.values[row * SIDE + column] : 0;
    }

    /** Raise the ground inside of a box, where height(point) is more than what is there. */
    raise({ left, right, bottom, top }, height) {
        const between = (value) => Math.max(0, Math.min(SIDE, value));
        const [west, east] = [between(Math.floor((left - this.west) / STEP)), between(Math.ceil((right - this.west) / STEP))];
        const [south, north] = [between(Math.floor((bottom - this.south) / STEP)), between(Math.ceil((top - this.south) / STEP))];
        for (let row = south; row < north; row++) {
            for (let column = west; column < east; column++) {
                const value = height([this.west + (column + 0.5) * STEP, this.south + (row + 0.5) * STEP]);
                if (value > this.values[row * SIDE + column]) {
                    this.values[row * SIDE + column] = value;
                    this.top = Math.max(this.top, value);
                    const block = (row >> SHIFT) * WIDE + (column >> SHIFT);
                    this.blocks[block] = Math.max(this.blocks[block], value);
                }
            }
        }
    }

    /** How high the horizon is in a direction, as a slope: metres up for each metre away. */
    horizon(east, north, x, y, from, enough = Infinity) {
        const { values, blocks } = this;
        const [startX, startY, wayX, wayY] = [(east - this.west) / STEP, (north - this.south) / STEP, x / STEP, y / STEP];
        let slope = 0;
        for (let away = from; away < REACH && slope < enough && (this.top - EYE) > slope * away;) {
            const [column, row] = [Math.floor(startX + wayX * away), Math.floor(startY + wayY * away)];
            if (column < 0 || row < 0 || column >= SIDE || row >= SIDE) {
                break;
            }
            const [blockX, blockY] = [column >> SHIFT, row >> SHIFT];
            if (blocks[blockY * WIDE + blockX] - EYE <= slope * away) {
                // Nothing in this block of 4 m is high enough: go to its other side
                const outX = wayX > 0 ? ((blockX + 1 << SHIFT) - startX) / wayX : wayX < 0 ? ((blockX << SHIFT) - startX) / wayX : Infinity;
                const outY = wayY > 0 ? ((blockY + 1 << SHIFT) - startY) / wayY : wayY < 0 ? ((blockY << SHIFT) - startY) / wayY : Infinity;
                away = Math.max(away, Math.min(outX, outY)) + 0.02;
                continue;
            }
            slope = Math.max(slope, (values[row * SIDE + column] - EYE) / Math.max(away, 0.05));
            away += Math.max(STEP, away * 0.02);
        }
        return slope;
    }
}

/** All that makes shade around the middle of the garden. */
function shadowsOf(garden, centre) {
    const [solid, leaves] = [new Heights(centre), new Heights(centre)];
    for (const { kind, points, height, radius, width } of garden.obstacles) {
        const world = points.map((point) => toWorld(point, garden.heading));
        if (radius) {
            const [x, y] = world[0];
            const [field, cone] = kind === "conifer" ? [solid, true] : [leaves, false];
            field.raise(boxOf(world, radius), (point) => {
                const away = Math.hypot(point[0] - x, point[1] - y) / radius;
                return away >= 1 ? 0 : height * (cone ? 1 - 0.85 * away : 0.5 + 0.5 * Math.sqrt(1 - away * away));
            });
        } else if (width) {
            const reach = Math.max(width / 2, 0.2);        // thinner, it would have holes between two heights
            solid.raise(boxOf(world, reach + STEP), (point) =>
                (world.some((end, index) => index && distanceTo(point, world[index - 1], end) <= reach) ? height : 0));
        } else {
            solid.raise(boxOf(world), (point) => (contains(world, point) ? height : 0));
        }
    }
    return { solid, leaves };
}

/** Hours of sun for each month over a grid that holds `area`, in the plan. `cells` is about how many points it has. */
function hoursOf(area, heading, { solid, leaves }, months, cells = 1800) {
    const box = boxOf(area);
    const step = Math.max(0.2, Math.sqrt((box.right - box.left) * (box.top - box.bottom) / cells));
    const [columns, rows] = [(box.right - box.left) / step, (box.top - box.bottom) / step].map((size) => Math.max(1, Math.ceil(size)));
    const count = columns * rows;
    const hours = months.map(() => new Float32Array(count));
    const under = new Uint8Array(count);        // what stands under a building has no sun to speak of
    const bins = new Set(months.flatMap(({ path }) => path.map(([, direction]) => Math.round(direction / TURN) % (360 / TURN))));
    const directions = [...bins].map((bin) => [bin, Math.sin(bin * TURN * RAD), Math.cos(bin * TURN * RAD)]);
    // [month, bin, slope of the sun], once for all the points
    const moments = months.flatMap(({ path }, month) => path.map(([, direction, height]) =>
        [month, Math.round(direction / TURN) % (360 / TURN), Math.tan(height * RAD)]));
    const [walls, trees] = [new Float32Array(360 / TURN), new Float32Array(360 / TURN)];
    for (let index = 0; index < count; index++) {
        const point = [box.left + (index % columns + 0.5) * step, box.bottom + (Math.floor(index / columns) + 0.5) * step];
        const [east, north] = toWorld(point, heading);
        if (solid.at(east, north) > EYE) {
            under[index] = 1;
            continue;
        }
        for (const [bin, x, y] of directions) {
            walls[bin] = solid.horizon(east, north, x, y, 0.3);
            trees[bin] = leaves.top ? leaves.horizon(east, north, x, y, 0) : 0;
        }
        for (const [month, bin, slope] of moments) {
            if (slope > walls[bin]) {
                hours[month][index] += slope > trees[bin] ? EACH : EACH * THROUGH[month];
            }
        }
    }
    return { box, step, columns, rows, hours, under };
}

/** One value for each point: a month from 1 to 12, or the mean of the growing season. */
function valuesOf({ hours }, period) {
    const months = period === "season" ? SEASON : [period];
    return hours[0].map((_, index) => months.reduce((sum, month) => sum + hours[month - 1][index], 0) / months.length);
}

/** What part of the light gets to a point at one moment: 0 in the shade, 1 in the sun. */
function lightAt([east, north], direction, height, month, { solid, leaves }) {
    const [x, y, slope] = [Math.sin(direction * RAD), Math.cos(direction * RAD), Math.tan(height * RAD)];
    if (solid.at(east, north) <= EYE && solid.horizon(east, north, x, y, 0.3, slope) >= slope) {
        return 0;
    }
    return leaves.top && leaves.horizon(east, north, x, y, 0, slope) >= slope ? THROUGH[month - 1] : 1;
}

/** Where the sun is at a minute of the day, between two known positions. Null at night. */
function sunAt({ path }, minute) {
    const next = path.findIndex(([each]) => each >= minute);
    if (next < 0 || (next === 0 && path[0][0] > minute)) {
        return null;
    }
    const [after, before] = [path[next], path[Math.max(0, next - 1)]];
    const part = after === before ? 0 : (minute - before[0]) / (after[0] - before[0]);
    return { direction: before[1] + (after[1] - before[1]) * part, height: before[2] + (after[2] - before[2]) * part };
}

/** The mean over a shape: {hours, months}, or null when it is under a building or out of the grid. */
function within(grid, points, period) {
    const { box, step, columns, rows, hours, under } = grid;
    const area = boxOf(points);
    const chosen = [];
    const [left, right] = [Math.floor((area.left - box.left) / step), Math.ceil((area.right - box.left) / step)];
    const [bottom, top] = [Math.floor((area.bottom - box.bottom) / step), Math.ceil((area.top - box.bottom) / step)];
    const collect = (isIn) => {
        for (let row = Math.max(0, bottom); row < Math.min(rows, top); row++) {
            for (let column = Math.max(0, left); column < Math.min(columns, right); column++) {
                const point = [box.left + (column + 0.5) * step, box.bottom + (row + 0.5) * step];
                if (!under[row * columns + column] && isIn(point)) {
                    chosen.push(row * columns + column);
                }
            }
        }
    };
    collect((point) => contains(points, point));
    if (!chosen.length) {
        collect(() => true);        // thinner than the grid: what is around it
    }
    if (!chosen.length) {
        return null;
    }
    const months = hours.map((values) => chosen.reduce((sum, index) => sum + values[index], 0) / chosen.length);
    const asked = period === "season" ? SEASON : [period];
    return { months, hours: asked.reduce((sum, month) => sum + months[month - 1], 0) / asked.length };
}

/** Square metres of each class inside the garden. */
function shares(grid, values, outline) {
    const found = { sun: 0, half: 0, shade: 0 };
    for (let index = 0; index < values.length; index++) {
        const point = [grid.box.left + (index % grid.columns + 0.5) * grid.step, grid.box.bottom + (Math.floor(index / grid.columns) + 0.5) * grid.step];
        if (!grid.under[index] && contains(outline, point)) {
            found[classOf(values[index])] += grid.step ** 2;
        }
    }
    return found;
}


globalThis.before = { shadowsOf, hoursOf, toWorld, middleOf };
})()
