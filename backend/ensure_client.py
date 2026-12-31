"""Build the local Windows client when sources or dependencies have changed."""

import os
import shutil
import subprocess
from pathlib import Path


def refresh(frontend):
    index = frontend / 'dist' / 'index.html'
    tool = frontend / 'node_modules' / '.bin' / ('vite.cmd' if os.name == 'nt' else 'vite')
    manifests = [frontend / 'package.json', frontend / 'package-lock.json']
    sources = [
        *manifests,
        frontend / 'index.html',
        frontend / 'vite.config.ts',
        *frontend.glob('tsconfig*.json'),
    ]
    for directory in ('src', 'public'):
        sources.extend((frontend / directory).rglob('*'))
    if index.exists() and all(
        path.stat().st_mtime_ns <= index.stat().st_mtime_ns for path in sources if path.is_file()
    ):
        return
    npm = shutil.which('npm.cmd' if os.name == 'nt' else 'npm')
    if not npm:
        raise SystemExit('Install Node.js with npm to build CommandX.')
    if not tool.exists() or any(p.stat().st_mtime_ns > tool.stat().st_mtime_ns for p in manifests):
        subprocess.run([npm, 'ci', '--no-audit'], cwd=frontend, check=True)
    subprocess.run([npm, 'run', 'build'], cwd=frontend, check=True)


if __name__ == '__main__':
    refresh(Path(__file__).resolve().parents[1] / 'frontend')
