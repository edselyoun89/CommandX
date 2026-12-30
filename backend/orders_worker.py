"""Serial scheduler for a single hosted installation. Failed cycles are visible via healthcheck."""

import subprocess
import sys
import time
from pathlib import Path


def main():
    while True:
        try:
            result = subprocess.run(
                [sys.executable, 'manage.py', 'reconcile_orders'], timeout=210, check=False
            )
            if result.returncode == 0:
                Path('/tmp/last-ok').touch()
            else:
                print('Order reconciliation needs operator attention', file=sys.stderr, flush=True)
        except subprocess.TimeoutExpired:
            print('Order reconciliation timed out', file=sys.stderr, flush=True)
        time.sleep(60)


if __name__ == '__main__':
    main()
