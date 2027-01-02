# Chess-Publisher Web

[Publish a macOS preview and update the website](docs/PUBLIC_MACOS_RELEASE.md)

ChessPublisher's maintained Web application, Tournament Hub and companion workflows. Native Apple Silicon macOS is the primary desktop product.

[Open ChessPublisher Web](https://chess-publisher.org/app/) · [Tournament Hub](https://chess-publisher.org/tournaments) · [macOS release center](https://github.com/kbilyal/ChessPublisher/blob/main/macOS/README.md)

## Development workflow
The source of truth is this GitHub repository. Development is intended for a normal local workstation workflow, primarily Linux + VS Code + ChatGPT + GitHub. No Google AI Studio source sync or runtime dependency is required.

Before changing code read:
1. `AGENTS.md`
2. `PROJECT-STATE.md`
3. `INTEGRATION-STATUS.json`
4. `INTEGRATION-GATE.md`
5. `PROTECTED-COMPONENTS.md`
6. `REGRESSION-GATES.md`
7. `NEXT-TASK.md`

## Current status
Authoritative Gacrux 1.12.66 + BBP 6.0.0 pairing/checking, transaction safety, FIDE rating database, Results Integrity lifecycle, and Online & Cloud beta.4 safe synchronization are integrated. Full production acceptance is still gated by live environment tests.

`HANDOFF_READY = false` until every required gate in `INTEGRATION-GATE.md` passes.

## Gacrux runtime

The server runs the pinned Python source in `engine/gacrux`. Use a Python environment with `python3 -m pip install -r engine/gacrux/requirements.txt` before starting the server. The browser build checks the same upstream revision and packages NetworkX, python-dateutil and six for offline use. The browser standings checker retains its isolated CP-TB-2026-01 correction. The individual pairing route remains Dutch-only.

## Core regression commands
```bash
npm run lint
npm run test:online-cloud
npm run build
npm run test:arch
npm run test:parity
npm run test:transactions
npm run test:finalization
npm run test:fide
```

Never replace unavailable authoritative engines with prototype logic on production routes.
