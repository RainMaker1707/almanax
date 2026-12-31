"""A headless Edge or Chrome, for the pages made by scripts. Driven through its debugging protocol."""
import base64
import json
import os
import shutil
import socket
import struct
import subprocess
import time
from pathlib import Path
from urllib.request import urlopen

_PLACES = [Path(os.environ.get(root, "C:/")) / folder for root in ("ProgramFiles(x86)", "ProgramFiles")
           for folder in ("Microsoft/Edge/Application/msedge.exe", "Google/Chrome/Application/chrome.exe")]
PROGRAM = next((str(path) for path in _PLACES if path.is_file()), None) or next(
    filter(None, map(shutil.which, ("chromium", "chromium-browser", "google-chrome", "google-chrome-stable", "microsoft-edge"))), None)


class Browser:
    def __init__(self, folder: Path, width=1200, height=1400):
        self.errors: list[str] = []
        self._process = subprocess.Popen(
            [PROGRAM, "--headless=new", "--remote-debugging-port=0", f"--user-data-dir={folder}", "--no-first-run",
             # 3D is drawn by the graphics card. The processor only does it on a machine that has none
             "--enable-unsafe-swiftshader", "about:blank"],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        port_file = folder / "DevToolsActivePort"
        self._wait(lambda: self._read(port_file).count("\n"), lambda: "the browser didn't start")
        port = int(self._read(port_file).split()[0])
        pages = json.load(urlopen(f"http://127.0.0.1:{port}/json", timeout=10))
        path = next(page for page in pages if page["type"] == "page")["webSocketDebuggerUrl"].split(str(port), 1)[1]
        self._socket = socket.create_connection(("127.0.0.1", port), timeout=60)
        self._socket.sendall(f"GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nUpgrade: websocket\r\n"
                             f"Connection: Upgrade\r\nSec-WebSocket-Key: {base64.b64encode(os.urandom(16)).decode()}\r\n"
                             "Sec-WebSocket-Version: 13\r\n\r\n".encode())
        self._input, self._id = self._socket.makefile("rb"), 0
        while self._input.readline() != b"\r\n":
            pass
        for domain in ("Page", "Runtime", "Log", "Network"):
            self.send(f"{domain}.enable")
        self.send("Emulation.setDeviceMetricsOverride", width=width, height=height, deviceScaleFactor=1, mobile=False)

    @staticmethod
    def _read(path: Path) -> str:
        """Windows refuses to open a file that the browser is still writing."""
        try:
            return path.read_text()
        except OSError:
            return ""

    def close(self):
        """Ask it to quit: stopping the first process would leave the others behind."""
        try:
            self.send("Browser.close")
        except (OSError, ValueError, struct.error):
            pass    # it can be gone before it answers
        self._input.close()
        self._socket.close()
        try:
            self._process.wait(10)
        except subprocess.TimeoutExpired:
            self._process.kill()

    def send(self, method: str, **params) -> dict:
        self._id += 1
        data, mask = json.dumps({"id": self._id, "method": method, "params": params}).encode(), os.urandom(4)
        size = struct.pack(">BH", 254, len(data)) if 125 < len(data) < 65536 else bytes([128 | len(data)])
        self._socket.sendall(b"\x81" + size + mask + bytes(byte ^ mask[i % 4] for i, byte in enumerate(data)))
        while True:
            message = self._receive()
            if message.get("id") == self._id:
                assert "error" not in message, message
                return message["result"]
            details = message.get("params", {})
            if message.get("method") == "Runtime.exceptionThrown":
                self.errors.append(str(details["exceptionDetails"]))
            elif message.get("method") == "Log.entryAdded" and details["entry"]["level"] == "error":
                if not details["entry"].get("url", "").endswith("/favicon.ico"):
                    self.errors.append(details["entry"]["text"])

    def _receive(self) -> dict:
        data, last = b"", False
        while not last:
            first, size = self._input.read(2)
            last = first & 128
            if size == 126:
                size, = struct.unpack(">H", self._input.read(2))
            elif size == 127:
                size, = struct.unpack(">Q", self._input.read(8))
            data += self._input.read(size)
        return json.loads(data)

    @staticmethod
    def _wait(condition, message, seconds: float = 30):
        """`message` is a function: the errors of the page come while waiting."""
        end = time.monotonic() + seconds
        while not condition():
            assert time.monotonic() < end, message()
            time.sleep(0.05)

    def run(self, script: str):
        result = self.send("Runtime.evaluate", expression=script, awaitPromise=True, returnByValue=True)
        assert "exceptionDetails" not in result, result
        return result["result"].get("value")

    def open(self, url: str):
        self.errors.clear()
        self.send("Page.navigate", url=url)

    def wait_for(self, text: str):
        """Until this text is on the page."""
        self._wait(lambda: text in (self.run("document.body?.innerText") or ""), lambda: f"'{text}' never came: {self.errors}")

    def wait_until(self, script: str):
        """Until this is true on the page."""
        self._wait(lambda: self.run(script), lambda: f"never true: {script} {self.errors}")

    def press(self, text: str):
        self.run(f"[...document.querySelectorAll('button')].find((each) => each.textContent === {json.dumps(text)}).click()")

    def drag(self, start: tuple[float, float], end: tuple[float, float]):
        middle = [(a + b) / 2 for a, b in zip(start, end)]
        for kind, (x, y) in (("mousePressed", start), ("mouseMoved", middle), ("mouseMoved", end), ("mouseReleased", end)):
            self.send("Input.dispatchMouseEvent", type=kind, x=x, y=y, button="left", buttons=1, clickCount=1)

    def click(self, x: float, y: float):
        for kind in ("mousePressed", "mouseReleased"):
            self.send("Input.dispatchMouseEvent", type=kind, x=x, y=y, button="left", clickCount=1)
