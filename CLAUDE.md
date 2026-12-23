# Underdoor

Sealed security reports for BNB Chain projects, carried by the Nym mixnet.

- `bun run check` runs lint and types. `bun test` runs the TypeScript tests.
- `forge test` runs the contract tests. Foundry must come first in `PATH` if another `forge` is installed.
- Every request the app makes goes through `src/core/route.ts`. Never call `fetch` anywhere else.
- Secrets live in Doppler, project `underdoor`. Never write them to a file in the repo.
- One change per pull request, squash merged.
