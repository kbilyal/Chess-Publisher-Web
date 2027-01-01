#!/usr/bin/env bash
set -euo pipefail

output="$(realpath -m "${1:?specify an output directory}")"
browser="$(realpath "${2:?specify a built browser engine directory}")"
source="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
commit=a12084883fa8bd84f09a678e53f288cf780060fa

# Resolve the authoritative legacy repository by immutable GitHub ID. The
# public release repository may reuse the former name after the migration.
legacy_repo="${CP_LEGACY_DESKTOP_REPO:-}"
if [[ -n "${LEGACY_DESKTOP_READ_TOKEN:-}" ]]; then
  legacy_repo="$(python3 - <<'PY'
import os, json, urllib.request
request = urllib.request.Request(
    'https://api.github.com/repositories/1341167147',
    headers={'Authorization': 'Bearer ' + os.environ['LEGACY_DESKTOP_READ_TOKEN'],
             'Accept': 'application/vnd.github+json'})
with urllib.request.urlopen(request, timeout=30) as response:
    data = json.load(response)
assert data['id'] == 1341167147
assert data['full_name'] in ('kbilyal/ChessPublisher', 'kbilyal/ChessPublisher-Legacy')
print(data['full_name'])
PY
)"
  cat > "$work/github-askpass" <<'SH'
#!/usr/bin/env bash
case "$1" in
  *Username*) printf '%s\n' x-access-token ;;
  *Password*) printf '%s\n' "$LEGACY_DESKTOP_READ_TOKEN" ;;
  *) exit 1 ;;
esac
SH
  chmod 700 "$work/github-askpass"
  export GIT_ASKPASS="$work/github-askpass" GIT_TERMINAL_PROMPT=0
fi
if [[ -z "$legacy_repo" ]]; then
  echo 'Set LEGACY_DESKTOP_READ_TOKEN or CP_LEGACY_DESKTOP_REPO with local Git credentials to build from the private pinned desktop source.' >&2
  exit 1
fi
case "$legacy_repo" in
  kbilyal/ChessPublisher|kbilyal/ChessPublisher-Legacy) ;;
  *) echo 'Unexpected legacy source repository' >&2; exit 1 ;;
esac

git init -q "$work"
if [[ -n "${LEGACY_DESKTOP_READ_TOKEN:-}" ]]; then
  git -C "$work" -c credential.helper= -c http.followRedirects=false fetch -q --depth 1 "https://github.com/$legacy_repo.git" "$commit"
  unset LEGACY_DESKTOP_READ_TOKEN GIT_ASKPASS GIT_TERMINAL_PROMPT
else
  git -C "$work" fetch -q --depth 1 "https://github.com/$legacy_repo.git" "$commit"
fi
git -C "$work" checkout -q --detach FETCH_HEAD
test "$(git -C "$work" rev-parse HEAD)" = "$commit"

mkdir -p "$output"
cp "$source"/{mac-sign-in.html,mac-sign-in.mjs,login.css,login.mjs,host.js,fide-cache.js,engine-adapter.js,autosave.js,registration-ui.js,workspace-ui.js,workspace.css,pdf-export.js,pdf-export.css} "$output/"
cp "$source/../../../src/cloud/autoSaveSyncStore.js" "$output/auto-save-sync.js"
cp "$source/../../../production-web/web/chess-results-browser-adapter.js" "$output/"
cp "$browser"/{pairing-format.mjs,pairing-worker.mjs} "$output/"
cp -R "$browser/runtime" "$output/runtime"
# Local-only spreadsheet parsing. Fetch the pinned Apache-2.0 distribution at build time.
curl -fsSL --retry 3 https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz -o "$work/sheetjs.tgz"
echo "8dc73fc3b00203e72d176e85b50938627c7b086e607c682e8d3c22c02bb99fe8  $work/sheetjs.tgz" | sha256sum -c -
tar -xOf "$work/sheetjs.tgz" package/xlsx.mjs > "$output/xlsx.mjs"
tar -xOf "$work/sheetjs.tgz" package/LICENSE > "$output/SheetJS-LICENSE.txt"
python "$source/build-workspace.py" "$work" "$output"
node "$work/TESTS/TRF26-RATING-EXPORT.cjs" "$output/workspace.html"
CP_ELIGIBILITY_HTML="$output/workspace.html" node --test "$work/TESTS/FIDE-ELIGIBILITY-REGRESSION.js"
