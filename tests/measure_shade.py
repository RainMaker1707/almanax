"""How fast the shade is, and how much faster it could still look.  python tests/measure_shade.py [garden.json]

Three things are timed on this computer: the calculation as it was before, the one of today, and the same page when it
calculates nothing. The screen shows a picture every few milliseconds: that is the least that any program can reach.
With a garden saved in a file, or the example.
"""
import json
import shutil
import sys
import tempfile
from pathlib import Path
from threading import Thread

HERE = Path(__file__).parent
sys.path[:0] = [str(HERE.parent), str(HERE)]

from almanax.server import create_server
from browser import Browser

SCRIPT = """(async () => {
    const [{ state, touch, change }, { Sky }, { example }] = await Promise.all(['state', 'sun', 'example'].map((name) => import(`/${name}.js`)));
    if (!state.garden.outline || !state.garden.obstacles.length) {
        change((garden) => Object.assign(garden, example()));
    }
    const { garden, months } = state, { heading } = garden;
    const middle = (list) => list.sort((a, b) => a - b)[list.length >> 1];
    // Four at once: the clock of a browser is only right to a tenth of a millisecond
    const time = (action, times) => middle(Array.from({ length: times }, (_, index) => {
        const start = performance.now();
        [0, 1, 2, 3].forEach((each) => action(index * 4 + each));
        return (performance.now() - start) / 4;
    }));
    const frames = async (action) => {
        const list = [];
        await new Promise(requestAnimationFrame);
        for (let index = 0, last = performance.now(); index < 120; index++) {
            action(index);
            await new Promise(requestAnimationFrame);
            const now = performance.now();
            list.push(now - last);
            last = now;
        }
        return middle(list);
    };
    const old = () => {
        const centre = before.toWorld(before.middleOf(garden.outline), garden.heading);
        before.hoursOf(garden.outline, garden.heading, before.shadowsOf(garden, centre), months, 1800);
    };
    const found = { solids: garden.obstacles.length, before: time(old, 3), all: time(() => new Sky().follow(garden, months).values('season'), 12) };
    const sky = new Sky();
    found.moves = garden.obstacles.map((solid) => {
        const { points } = solid;
        const move = (index) => { solid.points = points.map(([x, y]) => [x + index / 1000, y]); sky.follow(garden, months).values('season'); };
        move(0);
        const spent = time(move, 25);
        solid.points = points;
        return spent;
    });
    found.turn = time((index) => { garden.heading = (heading + index) % 360; sky.follow(garden, months).values('season'); }, 25);
    garden.heading = heading;
    const [solid] = garden.obstacles, { points } = solid;
    found.nothing = await frames(() => {});
    found.dragged = await frames((index) => { solid.points = points.map(([x, y]) => [x + index / 100, y]); touch(); });
    solid.points = points;
    return found;
})()"""


def main():
    folder = Path(tempfile.mkdtemp(prefix="almanax-"))
    server = create_server(0)
    Thread(target=server.serve_forever, daemon=True).start()
    browser = Browser(folder / "browser", 1440, 900)
    try:
        browser.open(f"http://localhost:{server.server_port}/")
        browser.wait_until("document.body?.dataset.ready === '1'")
        if len(sys.argv) > 1:
            garden = Path(sys.argv[1]).read_text(encoding="utf-8")
            browser.run(f"import('/state.js').then((all) => all.open({json.dumps(garden)}))")
        browser.run((HERE / "shade_before.js").read_text(encoding="utf-8"))
        found = browser.run(SCRIPT)
    finally:
        browser.close()
        server.shutdown()
        server.server_close()
        shutil.rmtree(folder, ignore_errors=True)
    sys.stdout.reconfigure(encoding="utf-8")
    before, moves = found["before"], sorted(found["moves"])
    print(f"Calcul des heures de soleil, {found['solids']} objets")
    for name, spent in (("avant", before), ("tout recalculer", found["all"]), ("tourner le jardin", found["turn"]),
                        ("déplacer un objet, cas médian", moves[len(moves) // 2]), ("  le plus rapide", moves[0]), ("  le plus lent", moves[-1])):
        print(f"  {name:32}{spent:8.2f} ms{before / spent:8.0f} fois plus vite")
    print("Une image à l'écran")
    print(f"  {'page qui ne calcule rien':32}{found['nothing']:8.2f} ms   le minimum pour tout programme")
    print(f"  {'pendant un déplacement':32}{found['dragged']:8.2f} ms   gain encore visible : {found['dragged'] / found['nothing']:.2f} fois au plus")
    print(f"  Gain visible maximal depuis l'ancien calcul seul : {before / found['nothing']:.0f} fois. 1000 fois demanderait un écran à {1000 / before * 1000:.0f} images par seconde.")


if __name__ == "__main__":
    main()
