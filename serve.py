"""Serve the simulations at http://localhost:8888/ for this computer only.

Each simulation is made of many small files that a browser requests at once.
`python3 -m http.server` queues only 5 waiting connections, so some of those requests
can fail and leave a page half loaded. This queues 128 and reuses connections.

    python3 serve.py [port]
"""

import functools
import http.server
from pathlib import Path
import sys


class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 128


class Handler(http.server.SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"  # keeps connections open between requests

    def end_headers(self) -> None:
        # Browsers may keep files but must check for edits, so a reload is never stale.
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_request(self, code="-", size="-") -> None:
        pass  # errors are still logged


def main() -> None:
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8888
    handler = functools.partial(Handler, directory=str(Path(__file__).resolve().parent))
    with Server(("127.0.0.1", port), handler) as server:
        print(f"Serving http://localhost:{port}/ (Ctrl+C stops it)", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
