"""Build a desktop installer with its version-matched terminal binary."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

root = Path(__file__).resolve().parents[1]
source = root / 'cmd/repolens-desktop'
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--platform', choices=['darwin/universal', 'windows/amd64', 'darwin/universal,windows/amd64'], required=True)
parser.add_argument('--output', type=Path, required=True)
parser.add_argument('--local', action='store_true', help='Use an ad-hoc macOS signature and skip notarization')
args = parser.parse_args()
version = json.loads((source / 'mygo.json').read_text())['version']
flags = f'-s -w -X github.com/ConteMan/repolens/internal/cli.Version={version} -X github.com/ConteMan/repolens/internal/update.distribution=desktop'
# Keep each invocation independent and preserve the config's relative icon path.
with tempfile.TemporaryDirectory(dir=source.parent, prefix='.desktop-build-') as tmp:
    package = Path(tmp)
    shutil.copytree(source, package, dirs_exist_ok=True)
    for platform in args.platform.split(','):
        target, arch = platform.split('/')
        for cpu in (['arm64', 'amd64'] if arch == 'universal' else [arch]):
            folder = package / 'resources' / f'{target}-{cpu}' / 'bin'
            folder.mkdir(parents=True)
            binary = folder / ('repolens.exe' if target == 'windows' else 'repolens')
            subprocess.run(['go', 'build', '-trimpath', '-ldflags', flags, '-o', binary, './cmd/repolens'], cwd=root,
                           env=dict(os.environ, GOOS=target, GOARCH=cpu, CGO_ENABLED='0'), check=True)
    subprocess.run(['go', 'tool', 'mygo', 'build', *(['-skip-notarize', '-sign', '-'] if args.local else []), '-platform', args.platform, '-o', args.output.resolve(), package], cwd=root, check=True)
