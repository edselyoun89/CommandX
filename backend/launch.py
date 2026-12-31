"""Serve the built application exclusively on IPv4 loopback."""

import os
import webbrowser

from commandx.wsgi import application
from django.conf import settings
from waitress import create_server

if __name__ == "__main__":
    if not settings.LOCAL_MODE:
        raise SystemExit("Local launcher requires LOCAL_MODE=true")
    if not (settings.PROJECT_ROOT / 'frontend/dist/index.html').is_file():
        raise SystemExit("Missing frontend build")
    port = int(os.getenv('COMMANDX_PORT', '8765'))
    server = create_server(
        application,
        host="127.0.0.1",
        port=port,
        threads=8,
        max_request_body_size=12 * 1024**2,
        expose_tracebacks=False,
    )
    url = f"http://127.0.0.1:{port}/"
    print("CommandX  " + url + "  |  Ctrl+C to stop", flush=True)
    if os.getenv('COMMANDX_SELF_TEST') == '1':
        import re
        from threading import Thread
        from urllib.error import HTTPError
        from urllib.request import urlopen

        Thread(target=server.run, daemon=True).start()
        with urlopen(url, timeout=6) as page:
            html = page.read().decode()
            asset = re.search('src="(/assets/[^"]+)', html).group(1)
            assert page.headers['Content-Security-Policy']
        assert urlopen(url + asset[1:], timeout=6).status == 200
        try:
            urlopen(url + 'api/servers/', timeout=6)
        except HTTPError as exc:
            assert exc.code == 401
        else:
            raise RuntimeError('Expected authentication')
        print('Local HTTP smoke test passed')
        server.close()
        raise SystemExit(0)
    if os.getenv("COMMANDX_NO_BROWSER") != "1":
        webbrowser.open(url)
    from threading import Event, Thread

    from api.monitoring import run

    stop = Event()
    worker = Thread(target=run, args=(stop,), name='commandx-watch', daemon=True)
    worker.start()
    try:
        server.run()
    finally:
        stop.set()
        worker.join(timeout=3)
