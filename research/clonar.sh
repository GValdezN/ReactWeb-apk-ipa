#!/usr/bin/env bash
# Clona los siete repositorios en el commit exacto que se auditó. Quedan en research/repos (fuera de Git).
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p repos
while read -r repo commit; do
  dir="repos/${repo#*/}"
  [ -d "$dir" ] || git clone -q "https://github.com/$repo.git" "$dir"
  git -C "$dir" checkout -q "$commit"
  echo "$repo $(git -C "$dir" rev-parse HEAD)"
done <<'LISTA'
apache/cordova-cli 981ddba7febff9a14a013668171159b49619e997
ionic-team/capacitor 4d6f62e645e1a96edc424ec3275f94f13533dddb
vardirhq/deploid 0f4d1a5e80fbb84b33c2faab7396ab3b5a31e68c
zapstore/goapk 260661035ee7fcd570758bf60081cb35644536fa
ionic-team/native-run ee9e382b4f44c1126a4462ecb65e418910a87a7a
danielpaulus/go-ios abba4dfcc5a0d8235ada81a720b586ede981cc70
xtool-org/xtool aa90c0bcd73e240b09cf7312c6acec33cd522ff5
LISTA
