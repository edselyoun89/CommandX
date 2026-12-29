#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
test -x .venv/bin/python || python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r backend/requirements.txt
python backend/init_env.py
python backend/manage.py migrate --noinput
(cd frontend && npm ci --no-audit && npm run build)
exec python backend/launch.py
