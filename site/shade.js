/* Keeps the hours of sun up to date with the garden. */

import { ask } from "./dom.js";
import { emit, OBSTACLES, on, state, touch } from "./state.js";
import { Sky } from "./sun.js";

const sky = new Sky(), spot = new Sky();
let crowns = new Map(), crownsOf = "";      // the sun of each fruit tree, until something moves
let known = "", waiting = 0, isDone = false, isRough = false;      // rough: the numbers beside the plan are late

const shading = () => state.garden.obstacles.filter(({ kind }) => !OBSTACLES[kind].isClear);

/** The hours of sun of a tree in the season, seen from the middle of its height, without its own shade. */
export function crownLight({ id, points: [[x, y]], height }) {
    const { heading, obstacles } = state.garden, key = JSON.stringify([heading, obstacles]);
    if (key !== crownsOf) {
        [crowns, crownsOf] = [new Map(), key];
    }
    if (!crowns.has(id)) {
        const others = shading().filter((each) => each.id !== id).map((each) => ({ ...each, height: each.height - height / 2 })).filter((each) => each.height > 0);
        const hours = spot.follow({ heading, obstacles: others, outline: [[x - 0.3, y - 0.3], [x + 0.3, y - 0.3], [x + 0.3, y + 0.3], [x - 0.3, y + 0.3]] }, state.months).values("season");
        crowns.set(id, hours.reduce((sum, each) => sum + each, 0) / hours.length);
    }
    return crowns.get(id);
}

/** Calculate the sun again if something that matters has changed, once for each picture on the screen. */
function refresh(done) {
    isDone ||= done;
    waiting ||= requestAnimationFrame(() => {
        waiting = 0;
        const { garden, months } = state;
        const detail = { done: isDone };
        isDone = false;
        // Chicken wire hides a few hundredths of the light, less than the calculation can tell
        const obstacles = shading();
        const key = JSON.stringify([garden.outline, garden.heading, obstacles]);
        if (key === known && !(isRough && detail.done)) {
            return;
        }
        known = key;
        isRough = !detail.done;
        state.grid = sky.follow({ ...garden, obstacles }, months);
        state.solids = sky.solids;
        emit("sun", detail);
    });
}

export function turnTo(heading) {
    state.garden.heading = ((Math.round(heading) % 360) + 360) % 360;
    touch();
}

export async function start() {
    state.months = await ask("sun.json");
    on("garden", ({ done }) => refresh(done));
}
