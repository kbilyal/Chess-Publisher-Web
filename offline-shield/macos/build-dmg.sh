#!/usr/bin/env bash
set -euo pipefail
test "$(uname -m)" = arm64
source_dir="$(cd "$(dirname "$0")/.." && pwd)"
qa_app="$(cd "${1:?generated QA workspace}" && pwd)"
manifest="$(cd "$(dirname "${2:?manifest digest file}")" && pwd)/$(basename "$2")"
output="${3:?output directory}"
mkdir -p "$output"
output="$(cd "$output" && pwd)"
staging="$(mktemp -d)"
trap 'rm -rf "$staging"' EXIT
app="$staging/ChessPublisher Offline Shield TEST.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources/shield"
cp "$source_dir/macos/Info.plist" "$app/Contents/Info.plist"
cp -R "$qa_app" "$app/Contents/Resources/app"
cp "$manifest" "$app/Contents/Resources/manifest.sha256"
cp "$source_dir"/{server,release,journal,recovery,fide-store,account-bridge}.mjs "$app/Contents/Resources/shield/"
cp "$source_dir/connect.html" "$app/Contents/Resources/shield/"
node "$source_dir/chrome-bridge/build.mjs" "$app/Contents/Resources/ChromeBridge"
node --check "$app/Contents/Resources/ChromeBridge/connect.js"
cp "$(command -v node)" "$app/Contents/Resources/node"
chmod +x "$app/Contents/Resources/node"
file "$app/Contents/Resources/node" | grep -q arm64
# Node is bundled: include its upstream license alongside the runtime.
node_dir="$(dirname "$(dirname "$(command -v node)")")"
test -f "$node_dir/LICENSE"
cp "$node_dir/LICENSE" "$app/Contents/Resources/NODE-LICENSE.txt"
swiftc -swift-version 5 -parse-as-library -target arm64-apple-macos12.0 "$source_dir/macos/Launcher.swift" -o "$app/Contents/MacOS/OfflineShield"
file "$app/Contents/MacOS/OfflineShield" | grep -q arm64
codesign --force --sign - "$app/Contents/Resources/node"
codesign --force --sign - "$app"
codesign --verify --deep --strict "$app"
"$app/Contents/MacOS/OfflineShield" --self-test
ln -s /Applications "$staging/Applications"
dmg="$output/ChessPublisher-Offline-Shield-TEST-arm64.dmg"
hdiutil create -volname "Offline Shield TEST" -srcfolder "$staging" -format UDZO -ov "$dmg"
hdiutil verify "$dmg"
mount="$(mktemp -d)"
hdiutil attach -readonly -nobrowse -mountpoint "$mount" "$dmg"
trap 'hdiutil detach "$mount" || true; rmdir "$mount" || true; rm -rf "$staging"' EXIT
codesign --verify --deep --strict "$mount/ChessPublisher Offline Shield TEST.app"
"$mount/ChessPublisher Offline Shield TEST.app/Contents/MacOS/OfflineShield" --self-test
hdiutil detach "$mount"
rmdir "$mount"
trap 'rm -rf "$staging"' EXIT
(cd "$output" && shasum -a 256 "$(basename "$dmg")" > SHA256SUMS.txt)
