/* A garden to look at before drawing one's own. */

import { newId } from "./state.js";

const box = (x, y, wide, high) => [[x, y], [x + wide, y], [x + wide, y + high], [x, y + high]];

export function example() {
    const zone = (kind, name, points, ...crops) => ({ id: newId(), kind, name, points, crops });
    const thing = (kind, points, height, more) => ({ id: newId(), kind, points, height, ...more });
    return {
        name: "Jardin d'exemple", years: {}, heading: 20, outline: [[-8, -9], [8, -9], [8, 8], [5, 10.5], [-8, 10.5]],
        zones: [
            zone("terrace", "Terrasse", box(-8, -9, 8, 3)),
            zone("bed", "Planche 1", box(-2.4, 5.4, 5, 1.2), "tomate", "basilic"),
            zone("bed", "Planche 2", box(-2.4, 3.2, 5, 1.2), "carotte", "oignon"),
            zone("bed", "Planche 3", box(-2.4, 1, 5, 1.2), "laitue", "radis", "epinard"),
            zone("bed", "Planche 4", box(-2.4, -1.2, 5, 1.2), "poireau", "chou-frise"),
            zone("path", "Allée", box(2.9, -6, 0.8, 13.4)),
            zone("greenhouse", "Serre", box(4.3, 2.6, 2.6, 4), "poivron", "concombre"),
            zone("orchard", "Petits fruits", box(-7, 0, 1.3, 7), "framboise", "groseille"),
            zone("compost", "Compost", box(6, -8.4, 1.3, 1.3)),
        ],
        obstacles: [
            thing("house", box(-9, -18, 13, 9), 7.5),
            thing("hedge", [[-8.4, -9], [-8.4, 10.5]], 2, { width: 0.8 }),
            thing("tree", [[6.4, 9.2]], 6, { radius: 2 }),
            thing("fence", [[8, -9], [8, 8]], 1.8, { width: 0.1 }),
        ],
    };
}
