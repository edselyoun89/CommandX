@echo off
setlocal
cd /d "%~dp0"
set "PY=.venv\Scripts\python.exe"
if not exist "%PY%" (
  py -3 -m venv .venv || goto fail
)
if not exist ".venv\commandx.ready" (
  "%PY%" -m pip install -r backend\requirements.txt || goto fail
  type nul > .venv\commandx.ready
)
"%PY%" backend\init_env.py || goto fail
"%PY%" backend\manage.py migrate --noinput || goto fail
"%PY%" backend\ensure_client.py || goto fail
"%PY%" backend\launch.py || goto fail
exit /b 0
:fail
echo CommandX could not start. Check the message above.
pause
exit /b 1
