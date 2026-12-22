#!/usr/bin/env bash
# Revisa la plantilla iOS en Linux: tipos contra declaraciones simuladas y pruebas reales de SiteFiles.
# Usa Docker con la imagen oficial de Swift. No necesita Xcode y no produce una app.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
docker run --rm -v "$root/templates/ios-webview/Sources/MobileApp:/src:ro" -v "$root/tests/ios-stubs:/stubs:ro" swift:latest bash -euc '
  mkdir /tmp/m /tmp/t && cd /tmp/m
  swiftc --version 2>&1 | head -1
  for m in UIKit WebKit SwiftUI; do swiftc -swift-version 5 -parse-as-library -emit-module -module-name $m -I . -o $m.swiftmodule /stubs/$m.swift; done
  swiftc -swift-version 5 -D DEBUG -parse-as-library -typecheck -warnings-as-errors -module-name MobileApp -I . /src/*.swift
  echo "tipos: ok (contra declaraciones simuladas)"
  cp /src/SiteFiles.swift /stubs/tests/main.swift /tmp/t/
  swiftc -swift-version 5 -o /tmp/t/run /tmp/t/*.swift && /tmp/t/run
'
