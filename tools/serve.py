"""Servidor local do protótipo web (substitui `py -m http.server`).

O http.server da stdlib tem fila de conexão curtíssima (5) e o navegador
abre dezenas de conexões paralelas (módulos, worker, chunks, texturas) —
o excesso era recusado com "connection refused" intermitente. Aqui:
ThreadingHTTPServer com fila de 128, escutando em 127.0.0.1.

Uso:  py tools\\serve.py [porta]   (default 8765)
"""
import functools
import http.server
import socket
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"


class Server(http.server.ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 128
    allow_reuse_address = True


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        # Sem isto o navegador guarda os módulos por heurística (Last-Modified)
        # e mistura versões de dias diferentes — o jogo nem abria. Versionamento
        # manual (?v=NN) acabou: os imports não têm mais query e tudo revalida
        # (no-cache = pode guardar, mas confere com o servidor; 304 quando igual).
        self.send_header('Cache-Control', 'no-cache, must-revalidate, max-age=0')
        self.send_header('Pragma', 'no-cache')
        super().end_headers()

    def setup(self):
        super().setup()
        # sem Nagle: header+body em segmentos minúsculos do loopback
        # somavam centenas de ms por request (delayed ACK)
        self.connection.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    # segundo argumento opcional: raiz servida (default web/; "dist" = build de produção)
    webroot = Path(sys.argv[2]) if len(sys.argv) > 2 else WEB
    if not webroot.is_absolute():
        webroot = ROOT / webroot
    handler = functools.partial(Handler, directory=str(webroot))
    with Server(("127.0.0.1", port), handler) as srv:
        print(f"Terelife em http://127.0.0.1:{port}/  (raiz: {webroot.name})  (Ctrl+C para parar)")
        try:
            srv.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
