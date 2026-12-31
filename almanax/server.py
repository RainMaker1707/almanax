"""Shows the site on this computer, as a host would: nothing but the files of site/."""
import errno
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HOST = "127.0.0.1"
PORT = 8050
SITE = Path(__file__).parent.parent / "site"


class _Handler(SimpleHTTPRequestHandler):
    # Windows can have other ideas about these in its registry
    extensions_map = {"": "application/octet-stream", ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
                      ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json",
                      ".webmanifest": "application/manifest+json"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, format, *args):
        pass


class Server(ThreadingHTTPServer):
    allow_reuse_address = os.name != "nt"       # on Windows, two programs could share the port silently
    request_queue_size = 128


def create_server(port: int = PORT) -> Server:
    return Server((HOST, port), partial(_Handler, directory=str(SITE)))


def serve(port: int = PORT) -> None:
    try:
        server = create_server(port)
    except OSError as error:
        if error.errno != errno.EADDRINUSE and getattr(error, "winerror", None) not in (10013, 10048):
            raise
        raise SystemExit(f"Le port {port} est déjà utilisé. Almanax tourne peut-être déjà : arrêtez-le avec Ctrl+C, ou utilisez --port.") from None
    with server:
        print(f"Almanax : http://localhost:{server.server_port} (Ctrl+C pour arrêter)", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
