from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(r"D:\GF_web_APP\.cache\w05-vercel-source-chat-e125-20261014\apps\client\dist\client\browser")


class SpaHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def do_GET(self):
        requested = urlsplit(self.path).path.lstrip("/")
        target = (ROOT / requested).resolve()
        try:
            target.relative_to(ROOT.resolve())
            exists = target.is_file() or target.is_dir()
        except ValueError:
            exists = False
        if not exists and Path(requested).suffix == "":
            self.path = "/index.html"
        super().do_GET()


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", 4177), SpaHandler)
    print(f"Serving {ROOT} at http://127.0.0.1:4177 with SPA fallback", flush=True)
    server.serve_forever()
