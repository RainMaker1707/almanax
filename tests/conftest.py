"""Every test has its own address, so its own garden in the browser."""
import json
import time
from http.client import HTTPConnection
from threading import Thread
from types import SimpleNamespace

import pytest

from almanax.server import create_server
from browser import PROGRAM, Browser

KEY = "almanax-garden"      # where the page keeps the garden in the browser


class Client:
    def __init__(self, port):
        self.port, self.url = port, f"http://localhost:{port}/"

    def get(self, path):
        connection = HTTPConnection("127.0.0.1", self.port, timeout=20)
        connection.request("GET", path)
        response = connection.getresponse()
        data = response.read()
        connection.close()
        return SimpleNamespace(status=response.status, data=data, headers=response.headers)


@pytest.fixture
def client():
    server = create_server(0)
    Thread(target=server.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True).start()
    yield Client(server.server_port)        # another port each time: the browser keeps another garden
    server.shutdown()
    server.server_close()


@pytest.fixture(scope="session")
def program(tmp_path_factory):
    if PROGRAM is None:
        pytest.skip("needs Edge or Chrome")
    browser = Browser(tmp_path_factory.mktemp("browser"), 1440, 900)
    yield browser
    browser.close()


class Page:
    """The page, as someone uses it."""

    def __init__(self, browser, client):
        self.browser, self.client = browser, client
        self.open()

    def open(self):
        self.browser.open(self.client.url)
        self.wait("document.body?.dataset.ready === '1'")

    def wait(self, script):
        self.browser.wait_until(f"!!({script})")

    def run(self, script):
        """`state` is the one of the page, `garden` what is drawn."""
        return self.browser.run(f"import('/state.js').then((all) => {{ const {{ state }} = all, {{ garden }} = state; return ({script}); }})")

    def at(self, x, y):
        """Where a point of the plan is on the screen."""
        return self.browser.run(f"""(() => {{ const plan = document.getElementById('plan').getBoundingClientRect(),
            [tx, ty, scale] = document.querySelector('.world').getAttribute('transform').match(/-?[\\d.]+(e-?\\d+)?/g).map(Number);
            return [plan.left + tx + {x} * scale, plan.top + ty - {y} * scale]; }})()""")

    def middle(self, selector):
        return self.browser.run(f"""(() => {{ const all = document.querySelector({json.dumps(selector)}); all.scrollIntoView({{ block: 'nearest' }});
            const box = all.getBoundingClientRect(); return [box.left + box.width / 2, box.top + box.height / 2]; }})()""")

    def drag(self, start, end):
        self.browser.drag(tuple(start), tuple(end))

    def click(self, place):
        self.browser.click(*place)

    def tool(self, kind):
        self.click(self.middle(f"[data-tool={kind}]"))

    def key(self, key, modifiers=0):
        for kind in ("keyDown", "keyUp"):
            self.browser.send("Input.dispatchKeyEvent", type=kind, key=key, modifiers=modifiers)

    def saved(self):
        self.wait("document.getElementById('saving').textContent === 'Enregistré'")
        return json.loads(self.browser.run(f"localStorage.getItem('{KEY}')"))


@pytest.fixture
def page(program, client):
    yield Page(program, client)
    assert not program.errors
    program.open("about:blank")
    program.wait_until("location.href === 'about:blank'")


class Phone(Page):
    """The same page on a phone, under fingers."""

    def open(self):
        super().open()
        # Until a page is painted, the browser ignores the fingers
        self.wait("performance.getEntriesByName('first-contentful-paint').length")
        self.browser.run("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 100))))")

    def touch(self, kind, *fingers):
        self.browser.send("Input.dispatchTouchEvent", type=f"touch{kind}", touchPoints=[{"x": x, "y": y, "id": index} for index, (x, y) in enumerate(fingers)])

    def tap(self, place):
        self.touch("Start", place)
        self.touch("End")
        time.sleep(0.1)

    def slide(self, *starts, to, hold=0):
        """One finger or more, from `starts` to `to`."""
        self.touch("Start", *starts)
        time.sleep(hold)
        for step in range(1, 9):
            self.touch("Move", *[[a + (b - a) * step / 8 for a, b in zip(start, end)] for start, end in zip(starts, to)])
        self.touch("End")
        time.sleep(0.1)


@pytest.fixture
def phone(tmp_path, client):
    """In a new browser each time: after two fingers, Edge loses the touches of a page at another address."""
    if PROGRAM is None:
        pytest.skip("needs Edge or Chrome")
    browser = Browser(tmp_path, 390, 844)
    try:
        browser.send("Emulation.setTouchEmulationEnabled", enabled=True, maxTouchPoints=5)
        browser.send("Emulation.setDeviceMetricsOverride", width=390, height=844, deviceScaleFactor=2, mobile=True)
        yield Phone(browser, client)
        assert not browser.errors
    finally:
        browser.close()
