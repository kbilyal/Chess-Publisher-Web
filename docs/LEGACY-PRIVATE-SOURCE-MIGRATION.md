# Legacy desktop source and public distribution migration

The native macOS application is the primary desktop product. Public macOS releases are distributed as verified DMGs and SHA-256 files from the binary-only release repository. The historical Windows/Linux desktop development is not promoted or distributed from the public website.

## Deployment dependency

The public site and Web workspace run on Cloudflare Worker `white-meadow-8069` at `https://chess-publisher.org`. The Companion and API deployments remain separate. The Web workspace still consumes exactly the historic desktop commit `a12084883fa8bd84f09a678e53f288cf780060fa`. Do not change this revision as part of the privacy migration. The old repository is identified by GitHub ID 1341167147; the source name may become `kbilyal/ChessPublisher-Legacy`, while the clean release repository may take the canonical ChessPublisher name.

GitHub Actions uses `LEGACY_DESKTOP_READ_TOKEN`, a fine-grained read-only Contents/Metadata credential scoped only to that legacy repository. Do not copy its value to logs, source, artifacts or public messages. The token currently expires 2027-04-01; renew through a scoped credential before expiry. Local builds require that environment variable or an explicit `CP_LEGACY_DESKTOP_REPO` matching the legacy repository, plus local Git authorization. Fork PRs do not get the secret; do not grant it to untrusted workflows.

## Cutover gates

- Validate the exact pinned commit with authenticated fetch and unchanged TRF/FIDE tests.
- Run the existing public-site and Web UI regression checks in PR CI, then production deployment and verify live Mac DMG/checksum, Web, Hub and manual links.
- Confirm Cloudflare Worker serves the live domain independently of the legacy GitHub Pages fallback.
- Preserve the full legacy repo privately; no destructive history operations. Keep the two existing open issues and historical artifacts there.
- Verify native source remains private; public release assets and docs only in the release repository. Web browser-delivered assets remain publicly accessible by design.
- After switching visibility, run a new authentic build against the private repository and verify the site again; restore legacy availability if a critical dependency fails before correcting it.
