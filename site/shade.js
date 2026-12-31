/* Keeps the hours of sun up to date with the garden. */

import { ask } from "./dom.js";
import { emit, OBSTACLES, on, state, touch } from "./state.js";
import { Sky } from "./sun.js";

const sky = new Sky();
let known = "", waiting = 0, isDone = false, isRough = false;      // rough: the numbers beside the plan are late

/** Calculate the sun again if something that matters has changed, once for each picture on the screen. */
function refresh(done) {
    isDone ||= done;
    waiting ||= requestAnimationFrame(() => {
        waiting = 0;
        const { garden, months } = state;
        const detail = { done: isDone };
        isDone = false;
        // Chicken wire hides a few hundredths of the light, less than the calculation can tell
        const obstacles = garden.obstacles.filter(({ kind }) => !OBSTACLES[kind].isClear);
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
