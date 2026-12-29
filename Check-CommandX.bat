@echo off
setlocal
cd /d "%~dp0"
set "PY=.venv\Scripts\python.exe"
if not exist "%PY%" exit /b 1
"%PY%" -m pip install -r backend\requirements-dev.txt || exit /b 1
"%PY%" -m pip check || exit /b 1
"%PY%" -m ruff check backend || exit /b 1
"%PY%" backend\manage.py check || exit /b 1
"%PY%" backend\manage.py makemigrations --check --dry-run || exit /b 1
pushd frontend
call npm.cmd ci --no-audit || exit /b 1
call npm.cmd run lint || exit /b 1
call npm.cmd run build || exit /b 1
popd
set "BROWSER_TEST=1"
pushd backend
..\.venv\Scripts\python.exe manage.py test api || exit /b 1
popd
echo Checks passed.
