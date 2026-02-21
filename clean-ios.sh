#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "[1/6] iOS-Artefakte löschen"
rm -rf "$ROOT_DIR/ios/build" "$ROOT_DIR/ios/Pods" "$ROOT_DIR/ios/Podfile.lock"

echo "[2/6] DerivedData löschen"
rm -rf "$HOME/Library/Developer/Xcode/DerivedData"/*

echo "[3/6] Simulatoren stoppen"
xcrun simctl shutdown all || true

echo "[4/6] Node-Dependencies prüfen"
cd "$ROOT_DIR"
npm install

echo "[5/6] Pods neu installieren"
cd "$ROOT_DIR/ios"
pod install --repo-update

echo "[6/6] Clean abgeschlossen"
echo "Nächster Schritt (optional Build-Test):"
echo "xcodebuild -workspace ios/ESP32_IMU_App.xcworkspace -scheme ESP32_IMU_App -configuration Debug -destination 'generic/platform=iOS Simulator' -jobs 1 build"
