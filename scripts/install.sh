#!/usr/bin/env bash
# Instala la CLI en Linux, WSL o macOS desde el paquete .tgz que está junto a este script (o el que indiques).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
pkg="${1:-$(ls "$here"/universal-mobile-cli-*.tgz "$here"/../dist-packages/universal-mobile-cli-*.tgz 2>/dev/null | tail -1 || true)}"
[ -n "$pkg" ] && [ -f "$pkg" ] || { echo "No encuentro universal-mobile-cli-*.tgz. Uso: $0 ruta/al/paquete.tgz" >&2; exit 1; }
pkg="$(cd "$(dirname "$pkg")" && pwd)/$(basename "$pkg")" # npm toma "carpeta/archivo" como un repositorio de GitHub
command -v node >/dev/null || { echo "Falta Node.js 22.12 o superior (24 si usarás Capacitor): https://nodejs.org" >&2; exit 1; }
npm install -g "$pkg"
mobile --version
