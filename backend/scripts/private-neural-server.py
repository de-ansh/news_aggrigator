"""One bounded neural request at a time; no body logs or outbound network."""
import json
import pathlib
import subprocess
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer

ROOT = pathlib.Path('/models/neural')
CAP = 36 * 1024 * 1024 + 32
SCRIPT = pathlib.Path('/app/piper-synthesize.py')

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def setup(self):
        super().setup()
        self.connection.settimeout(5)

    def respond(self, code, payload, content_type):
        self.send_response(code)
        self.send_header('Content-Type', content_type)
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def do_GET(self):
        if self.path != '/healthz':
            self.respond(404, b'', 'text/plain'); return
        ok = all((ROOT / 'model' / name).is_file() for name in ('en_US-ljspeech-medium.onnx', 'en_US-ljspeech-medium.onnx.json'))
        self.respond(200 if ok else 503, b'{"ok":true}' if ok else b'{"ok":false}', 'application/json')

    def do_POST(self):
        if self.path != '/render':
            self.respond(404, b'', 'text/plain'); return
        try:
            size = int(self.headers.get('Content-Length', '0'))
            if self.headers.get('Content-Type') != 'application/json' or not 0 < size <= 12000 or self.headers.get('Transfer-Encoding'):
                raise ValueError()
            body = self.rfile.read(size)
            if len(body) != size:
                raise ValueError()
            parts = json.loads(body)
            if not isinstance(parts,list) or not 1 <= len(parts) <= 8 or any(not isinstance(p,str) or not p.strip() or '\x00' in p for p in parts) or sum(len(p) for p in parts) > 500:
                raise ValueError()
        except (ValueError, TypeError, OSError):
            self.respond(400, b'', 'text/plain'); return
        try:
            result = subprocess.run([sys.executable, '-I', str(SCRIPT), str(ROOT)], input=body, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=23, check=True)
            if not 0 < len(result.stdout) <= CAP:
                raise ValueError()
            self.respond(200, result.stdout, 'application/octet-stream')
        except (subprocess.SubprocessError, OSError, ValueError):
            self.respond(422, b'', 'text/plain')

if __name__ == '__main__':
    HTTPServer(('0.0.0.0',11435), Handler).serve_forever()
