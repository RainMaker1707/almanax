/* Two ways to say where something is.
 *
 * plan: [x, y] metres to the right and up, as the garden is drawn. `heading` is the compass direction of its top.
 * drawing: SVG goes down, so a point of the plan is drawn at [x, -y]. */

const RAD = Math.PI / 180;

export const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const middleOf = (points) => [0, 1].map((axis) => (Math.min(...points.map((p) => p[axis])) + Math.max(...points.map((p) => p[axis]))) / 2);
export const round = (value, step = 0.01) => Math.round(value / step) * step;

export function boxOf(points, margin = 0) {
    const [xs, ys] = [0, 1].map((axis) => points.map((point) => point[axis]));
    return { left: Math.min(...xs) - margin, right: Math.max(...xs) + margin, bottom: Math.min(...ys) - margin, top: Math.max(...ys) + margin };
}

export function areaOf(points) {
    return Math.abs(points.reduce((sum, [x, y], index) => {
        const [nextX, nextY] = points[(index + 1) % points.length];
        return sum + x * nextY - nextX * y;
    }, 0)) / 2;
}

export function contains(points, [x, y]) {
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [a, b] = [points[i], points[j]];
        if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) {
            inside = !inside;
        }
    }
    return inside;
}

export function turned(points, [x, y], degrees) {
    const [cos, sin] = [Math.cos(degrees * RAD), Math.sin(degrees * RAD)];
    return points.map(([px, py]) => [x + (px - x) * cos - (py - y) * sin, y + (px - x) * sin + (py - y) * cos]);
}

const POINTS = ["nord", "nord-est", "est", "sud-est", "sud", "sud-ouest", "ouest", "nord-ouest"];
export const compass = (degrees) => POINTS[Math.round((((degrees % 360) + 360) % 360) / 45) % 8];
