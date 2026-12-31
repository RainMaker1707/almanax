/* Hours of sun in the garden, from the path of the sun (solarmap/sun.py) and the height of all that stands around.
 *
 * From each point of the garden, one looks at how high the horizon is in each direction: the sun is seen when it is above.
 * Each thing that makes shade gives its part of the horizon by a formula, without looking at what is between. The horizon is
 * kept: when one thing moves, only its own part is calculated again, and turning the garden changes nothing in it. Trees with
 * leaves are kept apart, because they let some light through, and more of it in winter. The ground is taken as flat.
 *
 * All is in the plan. A direction of the compass becomes one of the plan by taking `heading` away. */

import { boxOf, contains } from "./geo.js";

const EYE = 0.2;                // metres above the ground, where young plants are
const TURN = 3;                 // degrees between two directions of the horizon
const BINS = 360 / TURN;
const EACH = 1 / 6;             // hours between two positions of the sun, as sky.py gives them
const POINTS = 1800;            // about how many points the garden has
const RAD = Math.PI / 180;

export const FULL = 6, HALF = 3;        // hours of sun in a day: the usual limits of gardeners
export const SEASON = [4, 5, 6, 7, 8, 9];
export const classOf = (hours) => (hours >= FULL ? "sun" : hours >= HALF ? "half" : "shade");

/** The part of the light that goes through a tree with leaves, for each month from January. */
export const THROUGH = [0.65, 0.65, 0.6, 0.45, 0.2, 0.15, 0.15, 0.15, 0.2, 0.3, 0.55, 0.65];

/* What makes shade: walls all around a shape, a crown with leaves (a drum under half an egg), or a cone on a low drum */

const DRUM = 0.15;              // the part of a conifer that is as wide as its foot

/** Around a piece of wall or hedge, a little longer than it, so that the pieces meet at the corners. */
function around([ax, ay], [bx, by], reach) {
    const long = Math.hypot(bx - ax, by - ay) || 1;
    const [x, y] = [(bx - ax) / long * reach, (by - ay) / long * reach];
    return [[ax - x + y, ay - y - x], [bx + x + y, by + y - x], [bx + x - y, by + y + x], [ax - x - y, ay - y + x]];
}

const toTheLeft = (points) => (points.reduce((sum, [x, y], index) => {
    const [nextX, nextY] = points[(index + 1) % points.length];
    return sum + x * nextY - nextX * y;
}, 0) < 0 ? points.toReversed() : points);

function solidOf({ kind, points, height, radius, width }) {
    if (radius) {
        const [x, y] = points[0];
        return { isTree: kind !== "conifer", x, y, radius, height, box: boxOf(points, radius), holds: (point) => Math.hypot(point[0] - x, point[1] - y) < radius };
    }
    if (width) {
        const reach = Math.max(width / 2, 0.2);
        const walls = points.slice(1).map((end, index) => around(points[index], end, reach));
        return { height, box: boxOf(walls.flat()), walls, holds: (point) => walls.some((wall) => contains(wall, point)) };
    }
    return { height, box: boxOf(points), walls: [toTheLeft(points)], holds: (point) => contains(points, point) };
}

/* The horizon: for each point and each direction, a slope in metres up for each metre away */

const [wayX, wayY] = [Math.sin, Math.cos].map((turn) => Float64Array.from({ length: BINS }, (_, bin) => turn(bin * TURN * RAD)));

/** The first direction at or after the one of (x, y), clockwise. A table instead of an arctangent: ten times faster. */
const CELLS = 1024;             // for a quarter
const firsts = Uint8Array.from({ length: 4 * CELLS + 1 }, (_, index) => {
    const [quarter, part] = [Math.floor(index / CELLS), (index % CELLS) / CELLS];
    return Math.ceil((quarter * 90 + Math.atan2(part, 1 - part) / RAD) / TURN - 1e-9) % BINS;
});
function firstBin(x, y) {
    const part = x >= 0 ? (y > 0 ? x / (x + y) : 1 - y / (x - y)) : (y < 0 ? 2 + x / (x + y) : 3 + y / (y - x));
    const bin = firsts[part * CELLS | 0];
    return wayX[bin] * y - wayY[bin] * x >= 0 ? bin : (bin + 1) % BINS;
}

/** What the last solid changed in the horizon: [place, before, after] each time. To count only that, and to take it back. */
class Journal {
    size = 0;
    #room = 1 << 15;
    places = new Uint32Array(this.#room);
    before = new Float32Array(this.#room);
    after = new Float32Array(this.#room);

    add(place, before, after) {
        if (this.size === this.#room) {
            this.#room *= 2;
            for (const name of ["places", "before", "after"]) {
                const larger = new this[name].constructor(this.#room);
                larger.set(this[name]);
                this[name] = larger;
            }
        }
        this.places[this.size] = place;
        this.before[this.size] = before;
        this.after[this.size++] = after;
    }

    takeBack(slopes) {
        while (this.size) {
            this.size--;
            slopes[this.places[this.size]] = this.before[this.size];
        }
    }
}

/** Raise the horizon with straight walls. Seen from a point, the slope of a wall is a sum of two products for each direction. */
function raiseWalls({ xs, ys }, slopes, journal, points, top) {
    const count = points.length;
    const [cornersX, cornersY] = [0, 1].map((axis) => Float64Array.from(points, (point) => point[axis]));
    for (let index = 0, base = 0; index < xs.length; index++, base += BINS) {
        const [x, y] = [xs[index], ys[index]];
        let ax = cornersX[count - 1] - x, ay = cornersY[count - 1] - y, from = -1;
        for (let corner = 0; corner < count; corner++) {
            const bx = cornersX[corner] - x, by = cornersY[corner] - y;
            const side = ax * by - ay * bx;
            if (side < 0) {         // the wall turns its outside to the point
                const to = firstBin(bx, by);
                const p = top * (by - ay) / side, q = top * (ax - bx) / side;
                for (let bin = from < 0 ? firstBin(ax, ay) : from; bin !== to; bin = bin + 1 === BINS ? 0 : bin + 1) {
                    const slope = wayX[bin] * p + wayY[bin] * q;
                    if (slope > slopes[base + bin]) {
                        journal?.add(base + bin, slopes[base + bin], slope);
                        slopes[base + bin] = slope;
                    }
                }
                from = to;
            } else {
                from = -1;
            }
            ax = bx;
            ay = by;
        }
    }
}

/** Raise the horizon with a tree: the line from the eye that touches its crown. */
function raiseTree({ xs, ys }, slopes, journal, { isTree, x: treeX, y: treeY, radius, height }) {
    const wide = radius * radius;
    const middle = height / 2 - EYE, bulge = height * height / 4 / wide;        // of the half egg
    const top = height - EYE, fall = (1 - DRUM) * height / radius, edge = DRUM * height - EYE;        // of the cone
    for (let index = 0, base = 0; index < xs.length; index++, base += BINS) {
        const x = treeX - xs[index], y = treeY - ys[index];
        const far = x * x + y * y;
        if (far < wide) {
            for (let place = base; isTree && place < base + BINS; place++) {        // under the leaves, whatever the direction
                journal?.add(place, slopes[place], Infinity);
                slopes[place] = Infinity;
            }
            continue;
        }
        const first = firstBin(x, y), beyond = far - wide;
        for (let turn = -1; turn < 2; turn += 2) {
            for (let bin = turn < 0 ? (first + BINS - 1) % BINS : first, left = BINS / 2; left; left--, bin = (bin + turn + BINS) % BINS) {
                const along = wayX[bin] * x + wayY[bin] * y;
                const half = along * along - beyond;        // the square of half the way through the crown
                if (half <= 0 || along <= 0) {
                    break;
                }
                let slope;
                if (isTree) {
                    slope = (along * middle + Math.sqrt(Math.max(0, along * along * middle * middle - beyond * (middle * middle - bulge * half)))) / beyond;
                } else {
                    const near = along - Math.sqrt(half);
                    slope = edge / near;
                    const steep = far * fall * fall - top * top;
                    if (steep > 0) {
                        const touch = (top * along - Math.sqrt(Math.max(0, far - along * along) * steep)) / far;
                        const away = (top * touch - fall * fall * along) / (touch * touch - fall * fall);
                        if (away > near && away < 2 * along - near) {
                            slope = Math.max(slope, touch);
                        }
                    }
                }
                if (slope > slopes[base + bin]) {
                    journal?.add(base + bin, slopes[base + bin], slope);
                    slopes[base + bin] = slope;
                }
            }
        }
    }
}

function raise(points, horizon, solid, journal = null) {
    if (solid.height <= EYE) {
        return;
    }
    if (solid.radius) {
        raiseTree(points, solid.isTree ? horizon.leaves : horizon.walls, journal, solid);
    } else {
        solid.walls.forEach((wall) => raiseWalls(points, horizon.walls, journal, wall, solid.height - EYE));
    }
}

/** Count in `covered` how many solids stand on each point. */
function cover({ box, step, columns, rows, xs, ys }, covered, solid, by) {
    if (solid.isTree || solid.height <= EYE) {
        return;
    }
    const [left, right] = [solid.box.left, solid.box.right].map((x) => Math.max(0, Math.min(columns, Math.round((x - box.left) / step))));
    const [low, high] = [solid.box.bottom, solid.box.top].map((y) => Math.max(0, Math.min(rows, Math.round((y - box.bottom) / step))));
    for (let row = low; row < high; row++) {
        for (let index = row * columns + left; index < row * columns + right; index++) {
            if (solid.holds([xs[index], ys[index]])) {
                covered[index] += by;
            }
        }
    }
}

/** The points where the sun is counted, over a grid that holds the outline. */
function pointsOf(outline) {
    const box = boxOf(outline);
    const step = Math.max(0.2, Math.sqrt((box.right - box.left) * (box.top - box.bottom) / POINTS));
    const [columns, rows] = [(box.right - box.left) / step, (box.top - box.bottom) / step].map((size) => Math.max(1, Math.ceil(size)));
    const count = columns * rows;
    return { box, step, columns, rows, xs: Float64Array.from({ length: count }, (_, index) => box.left + (index % columns + 0.5) * step),
        ys: Float64Array.from({ length: count }, (_, index) => box.bottom + (Math.floor(index / columns) + 0.5) * step) };
}

/** Keeps the horizon from one time to the next. follow(garden, months) gives the grid of the hours of sun. */
export class Sky {
    #area = "";
    #keys = [];
    #last = -1;                 // the solid that came last on the horizon: `journal` can take it back
    #journal = new Journal();
    #heading = null;
    #counts = new Map();        // for each period, how the sun is counted and the hours without the last solid
    solids = [];                // all that makes shade, for the live shadows too

    follow({ outline, heading, obstacles }, months) {
        const keys = obstacles.map((each) => JSON.stringify(each));
        const changed = keys.flatMap((key, index) => (key === this.#keys[index] ? [] : [index]));
        const isSame = keys.length === this.#keys.length && !changed.length;
        const isOne = keys.length === this.#keys.length && changed.length === 1;
        const before = this.solids[this.#last];
        this.solids = keys.map((key, index) => (key === this.#keys[index] ? this.solids[index] : solidOf(obstacles[index])));
        this.#keys = keys;
        const area = outline ? JSON.stringify(outline) : "";
        const isElsewhere = area !== this.#area;
        this.#area = area;
        if (!outline) {
            return null;
        }
        if (isElsewhere) {
            this.points = pointsOf(outline);
            const count = this.points.xs.length;
            this.horizon = { walls: new Float32Array(count * BINS), leaves: new Float32Array(count * BINS) };
            this.under = new Uint8Array(count);
        }
        if (isOne && changed[0] === this.#last && !isElsewhere) {
            this.#journal.takeBack(this.#slopes(before));
            cover(this.points, this.under, before, -1);
            this.#put(this.solids[this.#last]);
        } else if (!isSame || isElsewhere) {
            // The one that changed goes last: it will most likely change again
            this.#last = isOne ? changed[0] : this.solids.length - 1;
            this.#journal.size = 0;
            this.#counts.clear();
            [this.horizon.walls, this.horizon.leaves, this.under].forEach((values) => values.fill(0));
            this.solids.forEach((solid, index) => {
                if (index !== this.#last) {
                    raise(this.points, this.horizon, solid);
                    cover(this.points, this.under, solid, 1);
                }
            });
            if (this.solids.length) {
                this.#put(this.solids[this.#last]);
            }
        }
        if (heading !== this.#heading) {
            this.#heading = heading;
            this.#counts.clear();
        }
        return new Grid(this.points, this.under, (period) => this.#hours(period, months));
    }

    #slopes(solid) {
        return solid.isTree ? this.horizon.leaves : this.horizon.walls;
    }

    #put(solid) {
        raise(this.points, this.horizon, solid, this.#journal);
        cover(this.points, this.under, solid, 1);
    }

    #hours(period, months) {
        const { under } = this;
        let known = this.#counts.get(period);
        if (!known) {
            const count = countOf(period === "season" ? SEASON : [period], this.#heading, months);
            known = { count, hours: hoursOf(count, this.horizon, under.length) };
            this.#follow(known, known.hours, 1);
            this.#counts.set(period, known);
        }
        const hours = known.hours.slice();
        this.#follow(known, hours, -1);
        for (let index = 0; index < hours.length; index++) {
            hours[index] = under[index] ? 0 : Math.max(0, hours[index]);        // under a building, no sun to speak of
        }
        return hours;
    }

    /** Take from the hours what the last solid hides, or give it back. */
    #follow({ count }, hours, sign) {
        if (!this.solids.length) {
            return;
        }
        const { isTree } = this.solids[this.#last];
        const other = isTree ? this.horizon.walls : this.horizon.leaves;
        const { size, places, before, after } = this.#journal;
        for (let index = 0; index < size; index++) {
            const place = places[index], point = place / BINS | 0, bin = place - point * BINS;
            if (count.starts[bin] >= 0) {
                hours[point] += sign * (isTree ? lostTo(count, bin, other[place], after[index]) - lostTo(count, bin, other[place], before[index])
                    : lostTo(count, bin, after[index], other[place]) - lostTo(count, bin, before[index], other[place]));
            }
        }
    }
}

/* Counting. For each direction, the positions of the sun from the lowest, and the hours lost when the horizon hides the first ones */

const QUICK = 32;       // where to start looking, for slopes up to 2: hardly ever more than one step remains

function countOf(chosen, heading, months) {
    const moments = Array.from({ length: BINS }, () => []);
    for (const month of chosen) {
        for (const [, direction, height] of months[month - 1].path) {
            moments[Math.round((direction - heading) / TURN + 2 * BINS) % BINS].push([Math.tan(height * RAD), THROUGH[month - 1]]);
        }
    }
    const each = EACH / chosen.length;
    const steps = [], toWall = [], toLeaves = [];
    const starts = new Int32Array(BINS).fill(-1), quick = new Uint16Array(BINS * QUICK);
    moments.forEach((list, bin) => {
        if (!list.length) {
            return;
        }
        starts[bin] = steps.length;
        let [wall, leaves] = [0, 0];
        for (const [slope, through] of [...list.sort((a, b) => a[0] - b[0]), [Infinity, 1]]) {
            steps.push(slope);
            toWall.push(wall);
            toLeaves.push(leaves);
            wall += each;
            leaves += each * (1 - through);
        }
        for (let part = 0, at = starts[bin]; part < QUICK; part++) {
            while (steps[at] <= part * 2 / QUICK) {
                at++;
            }
            quick[bin * QUICK + part] = at;
        }
    });
    return { starts, quick, bins: Uint8Array.from(moments.flatMap((list, bin) => (list.length ? [bin] : []))), steps: Float32Array.from(steps),
        toWall: Float64Array.from(toWall), toLeaves: Float64Array.from(toLeaves), all: chosen.reduce((sum, month) => sum + months[month - 1].path.length, 0) * each };
}

/** How many positions of the sun are under a slope, as a place in the lists. */
function hiddenBy({ quick, steps }, bin, slope) {
    let at = quick[bin * QUICK + (slope < 2 ? slope * (QUICK / 2) | 0 : QUICK - 1)];
    while (steps[at] <= slope && steps[at] !== Infinity) {
        at++;
    }
    return at;
}

function lostTo(count, bin, wall, leaf) {
    const at = hiddenBy(count, bin, wall);
    return leaf > wall ? count.toWall[at] - count.toLeaves[at] + count.toLeaves[hiddenBy(count, bin, leaf)] : count.toWall[at];
}

function hoursOf(count, { walls, leaves }, length) {
    const hours = new Float32Array(length);
    const { bins, all, quick, steps, starts, toWall } = count;
    const [lowest, used] = [Float32Array.from(bins, (bin) => steps[starts[bin]]), bins.length];
    for (let index = 0, base = 0; index < length; index++, base += BINS) {
        let lost = 0;
        for (let each = 0; each < used; each++) {
            const bin = bins[each], wall = walls[base + bin], leaf = leaves[base + bin];
            if (leaf > wall) {
                lost += lostTo(count, bin, wall, leaf);
            } else if (wall >= lowest[each]) {      // the most common case, written out: it is the longest loop of all
                let at = quick[bin * QUICK + (wall < 2 ? wall * (QUICK / 2) | 0 : QUICK - 1)];
                while (steps[at] <= wall) {
                    at++;
                }
                lost += toWall[at];
            }
        }
        hours[index] = all - lost;
    }
    return hours;
}

/** Hours of sun over the garden. Each period is counted when it is asked for: for as long as this grid is the last one. */
class Grid {
    #known = new Map();
    #count;

    constructor({ box, step, columns, rows }, under, count) {
        Object.assign(this, { box, step, columns, rows, under });
        this.#count = count;
    }

    /** One value for each point: for a month from 1 to 12, or the mean of the growing season. */
    values(period) {
        if (!this.#known.has(period)) {
            this.#known.set(period, this.#count(period));
        }
        return this.#known.get(period);
    }
}

export const valuesOf = (grid, period) => grid.values(period);

/* The shadows of one moment, as outlines: exact at any size */

/** Draw on a canvas the shadow of each solid, when `x` and `y` are how far a height of one metre throws it. */
export function shadowPath(solid, x, y) {
    const path = new Path2D();
    const add = (points) => { points.forEach((point, index) => (index ? path.lineTo(...point) : path.moveTo(...point))); path.closePath(); };
    if (solid.height <= EYE) {
        return path;
    }
    const top = solid.height - EYE;
    if (!solid.radius) {
        // The shape, the same where its top falls, and what each side sweeps. All turn to the left, so that they add up
        for (const wall of solid.walls) {
            const fallen = wall.map((point) => [point[0] + x * top, point[1] + y * top]);
            add(wall);
            add(fallen);
            wall.forEach((a, index) => {
                const next = (index + 1) % wall.length;
                add(toTheLeft([a, wall[next], fallen[next], fallen[index]]));
            });
        }
        return path;
    }
    // Around a tree: the farthest point of its shadow in each direction
    const { radius, height, isTree } = solid;
    add(Array.from({ length: 72 }, (_, index) => {
        const [outX, outY] = [Math.cos(index * 5 * RAD), Math.sin(index * 5 * RAD)];
        const push = x * outX + y * outY;
        let [px, py] = [radius * outX, radius * outY];
        if (push > 0 && isTree) {
            const [low, bulge] = [Math.max(0, height / 2 - EYE), height / 2];
            const long = Math.hypot(radius, bulge * push);
            [px, py] = [low * x + (radius * radius * outX + bulge * bulge * push * x) / long, low * y + (radius * radius * outY + bulge * bulge * push * y) / long];
        } else if (push > 0) {
            const low = Math.max(0, DRUM * height - EYE);
            [px, py] = top * push > radius + low * push ? [top * x, top * y] : [px + low * x, py + low * y];
        }
        return [solid.x + px, solid.y + py];
    }));
    return path;
}

/** Where the sun is at a minute of the day, between two known positions. Null at night. */
export function sunAt({ path }, minute) {
    const next = path.findIndex(([each]) => each >= minute);
    if (next < 0 || (next === 0 && path[0][0] > minute)) {
        return null;
    }
    const [after, before] = [path[next], path[Math.max(0, next - 1)]];
    const part = after === before ? 0 : (minute - before[0]) / (after[0] - before[0]);
    return { direction: before[1] + (after[1] - before[1]) * part, height: before[2] + (after[2] - before[2]) * part };
}

/** The mean over a shape: {hours, months}, or null when it is under a building or out of the grid. */
export function within(grid, points, period) {
    const { box, step, columns, rows, under } = grid;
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
    const mean = (asked) => { const values = grid.values(asked); return chosen.reduce((sum, index) => sum + values[index], 0) / chosen.length; };
    return { hours: mean(period), get months() { return Array.from({ length: 12 }, (_, index) => mean(index + 1)); } };
}

/** Square metres of each class inside the garden. */
export function shares(grid, values, outline) {
    const found = { sun: 0, half: 0, shade: 0 };
    for (let index = 0; index < values.length; index++) {
        const point = [grid.box.left + (index % grid.columns + 0.5) * grid.step, grid.box.bottom + (Math.floor(index / grid.columns) + 0.5) * grid.step];
        if (!grid.under[index] && contains(outline, point)) {
            found[classOf(values[index])] += grid.step ** 2;
        }
    }
    return found;
}

