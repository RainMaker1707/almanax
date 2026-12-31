/* Making the elements of the page. Text is always text: nothing typed or received is read as HTML. */

function fill(element, properties, children) {
    for (const [name, value] of Object.entries(properties ?? {})) {
        if (value === null || value === undefined || value === false) {
            continue;
        }
        if (name.startsWith("on")) {
            element.addEventListener(name.slice(2), value);
        } else if (name === "class") {
            element.setAttribute("class", value);
        } else if (name === "css") {
            for (const [property, text] of Object.entries(value)) {
                element.style.setProperty(property, text);
            }
        } else if (name === "value" || name === "checked") {
            element[name] = value;
        } else {
            element.setAttribute(name, value === true ? "" : value);
        }
    }
    element.append(...children.flat(3).filter((child) => child !== null && child !== undefined && child !== false));
    return element;
}

export const el = (tag, properties, ...children) => fill(document.createElement(tag), properties, children);
export const svg = (tag, properties, ...children) => fill(document.createElementNS("http://www.w3.org/2000/svg", tag), properties, children);

export const number = (value, digits = 1) => value.toLocaleString("fr-BE", { maximumFractionDigits: digits, minimumFractionDigits: 0 });
export const clock = (minute) => `${Math.floor(minute / 60)} h ${String(Math.round(minute % 60)).padStart(2, "0")}`;
export const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

/** One of the files of the site. */
export async function ask(file) {
    try {
        const reply = await fetch(file);
        if (reply.ok) {
            return await reply.json();
        }
    } catch { /* the same as a refusal */ }
    throw new Error("Almanax n'a pas pu se charger. Vérifiez la connexion, puis rechargez la page.");
}

/** A finger, on a phone or a tablet. */
export const isTouch = matchMedia("(pointer: coarse)").matches;

let hiding;
/** `back` undoes what the message tells. */
export function say(message, isError = false, back = null) {
    const box = document.getElementById("message");
    box.replaceChildren(message, ...(back ? [el("button", { type: "button", onclick: () => { unsay(); back(); } }, "Annuler")] : []));
    box.className = isError ? "shown error" : "shown";
    clearTimeout(hiding);
    hiding = setTimeout(() => { box.className = ""; }, isError ? 9000 : back ? 7000 : 4500);
}

/** What the message would undo is no longer the last thing done. */
export function unsay() {
    const box = document.getElementById("message");
    if (box.querySelector("button")) {
        box.className = "";
    }
}

/** A card that opens from a button, over the page. It closes with the same button, Escape or a press beside it. */
export function menu(button, card, isInside = "") {
    const show = (isOpen) => {
        card.hidden = !isOpen;
        button.setAttribute("aria-expanded", String(isOpen));
    };
    button.addEventListener("click", () => show(card.hidden));
    document.addEventListener("pointerdown", ({ target }) => {
        if (!card.hidden && !card.contains(target) && !button.contains(target) && !(isInside && target.closest(isInside))) {
            show(false);
        }
    });
    window.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && !card.hidden) {
            show(false);
            button.focus();
        }
    });
    return show;
}

const HOLD = 250;       // milliseconds: a finger that moves sooner scrolls the list

/** Something that is pressed, or dragged onto the plan. A finger first holds it. `drop(x, y)` gets the place on the screen. */
export function draggable(element, { ghost, tap, drop, over }) {
    let dragged = false, image = null;
    element.addEventListener("pointerdown", (down) => {
        if (down.button || image) {
            return;
        }
        const byFinger = down.pointerType === "touch";
        const place = ({ clientX, clientY }) => { image.style.transform = `translate(${clientX}px, ${clientY}px)`; };
        const take = (event) => {
            image = el("div", { class: "ghost" }, ghost());
            document.body.append(image);
            place(event);
        };
        const waiting = byFinger ? setTimeout(() => { take(down); navigator.vibrate?.(12); }, HOLD) : 0;
        const move = (event) => {
            if (event.pointerId !== down.pointerId) {
                return;
            }
            if (!image && Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) > 7) {
                if (byFinger) {
                    return clearTimeout(waiting);
                }
                take(event);
            }
            if (image) {
                place(event);
                over?.(event.clientX, event.clientY);
            }
        };
        const stop = (event) => {
            if (event.pointerId !== down.pointerId) {
                return;
            }
            clearTimeout(waiting);
            for (const [name, action] of [["pointermove", move], ["pointerup", stop], ["pointercancel", stop]]) {
                window.removeEventListener(name, action);
            }
            over?.(null);
            if (image) {
                image.remove();
                image = null;
                // Released on the same element, a click follows: it is not a press
                dragged = true;
                setTimeout(() => { dragged = false; });
                if (event.type === "pointerup") {
                    drop(event.clientX, event.clientY);
                }
            }
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", stop);
        window.addEventListener("pointercancel", stop);
    });
    // Once it is held, the finger carries it instead of scrolling
    element.addEventListener("touchmove", (event) => image && event.cancelable && event.preventDefault(), { passive: false });
    element.addEventListener("contextmenu", (event) => isTouch && event.preventDefault());
    element.addEventListener("click", (event) => dragged || tap(event));
    element.addEventListener("dragstart", (event) => event.preventDefault());
    return element;
}
