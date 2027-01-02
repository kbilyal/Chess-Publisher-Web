# Public ChessPublisher macOS release

Use this guide for an owner-approved public Apple Silicon preview. Start in the Web repository root with Python 3 and GitHub CLI signed in. For native builds and publication, also follow the private Mac repository's `AGENTS.md` and `docs/PUBLIC_RELEASE_RUNBOOK.md`. This guide grants no standing permission to publish.

## Update the site after the public preview is available

Run this command with the actual verified installer path. The matching `-SHA256.txt` must be beside it.

```bash
python3 deploy/public-site/marketing/release.py --prepare "/path/to/ChessPublisher-macOS-VERSION-BUILD.dmg"
```

The command checks repository identities, installer name, checksum, release status, notes, asset names and the anonymously downloaded installer. It updates **only** `deploy/public-site/marketing/release.json`. It never uploads files, publishes a draft, commits, pushes or deploys. A newer build must have a unique increasing number. Rerunning the same verified release is safe.

The website builds the download page and both manuals from that record. The release checks use the same record. Keep the Tournament Hub at `/` and `/tournaments`. The source template `marketing/index.html` becomes `/download`. The historical `macos-focus.py` is outside the production workflow.

This helper covers the existing ad-hoc, unnotarized macOS 26+ preview. If signing, minimum OS, update support or channel changes, update the templates, installation guidance and tests before release. Check feature descriptions and shortcuts against the actual app. Never label an unverified build stable or notarized.

## If the public release does not exist yet

1. Confirm the owner requested publication of this exact build. Check branch, uncommitted changes, test results, private changelog and private source revision. Verify the app's bundle version and build, arm64 architecture, signing, notarization, installation and launch. Reuse an existing verified DMG. Routine builds and Sparkle updates follow the private native policy.
2. Resolve GitHub identities using `gh api repositories/ID`. Require private native source **1514270561**, public docs and binaries **1520417193** and Web **1355227034**. Verify the public target tree contains only approved public material. Never publish native source, credentials, private tags or signing keys.
3. Set the following variables to verified values in a shell with the native release directory as the working directory. Use the approved notes file. Stop if the tag already exists and compare its assets. Never clobber a release.

```bash
set -eu
: "${VERSION:?}" "${BUILD:?}" "${PUBLIC_NOTES:?}"
REPO="$(gh api repositories/1520417193 --jq .full_name)"
case "$REPO" in kbilyal/ChessPublisher|kbilyal/ChessPublisher-Releases) ;; *) exit 1 ;; esac
test "$(gh api repositories/1520417193 --jq .private)" = false
test "$(gh api repositories/1514270561 --jq .private)" = true
TAG="macos-v$VERSION-b$BUILD"
STEM="ChessPublisher-macOS-$VERSION-$BUILD"
DOCS="$(gh api "repos/$REPO/commits/main" --jq .sha)"
shasum -a 256 -c "$STEM-SHA256.txt"
gh release create "$TAG" "$STEM.dmg" "$STEM-SHA256.txt" --repo "$REPO" \
  --target "$DOCS" --title "ChessPublisher for macOS $VERSION (Build $BUILD) Preview" \
  --notes-file "$PUBLIC_NOTES" --draft --prerelease --latest=false
gh release view "$TAG" --repo "$REPO" --json tagName,isDraft,isPrerelease,assets,body
```

4. Compare both uploaded assets and the draft notes against the approved local files. Verify the public target commit. After approval and successful checks, publish the draft with `gh release edit "$TAG" --repo "$REPO" --draft=false --prerelease --latest=false`. Update the public repository's README and macOS/README.md. Return to the Web checkout and run the preparation command above.

## Verify and deploy

```bash
python3 deploy/public-site/marketing/test-release.py
python3 deploy/public-site/marketing/release.py --verify-public
node tests/cloud/beta96-sync-freeze-protected-contract.test.mjs
npm run lint && npm run build
git diff --check
git diff -- deploy/public-site/marketing/release.json
```

Follow the Web repository gates and record the results. Review the release diff and use the normal PR process. Check **Deploy Public Website** on the PR, including Chromium mobile tests. A push to main that changes the release manifest triggers the Cloudflare deployment. Manual workflow dispatch validates only. Monitor the run for the exact merged commit and confirm the live deployment step succeeded.

Check the live Hub, a shared tournament URL, /app/, /download, both manuals, feedback, release notes, checksum and DMG in a signed-out browser. Compare the downloaded SHA-256 with the approved installer. Record the release URL, Web commit, deployment run, digest and results. Recheck source privacy and the public tag tree.

If validation fails, keep the current site live and correct the cause. For a bad deployment revert the website release commit through the same checks to the last verified public build. Preserve existing releases and tags. Never bypass failed verification or enable Sparkle as part of a website-only update.
