# For judges

Live app: <https://underdoor.adoranto737.workers.dev/app>. Film and measurements: [front page](https://underdoor.adoranto737.workers.dev), [evidence page](https://underdoor.adoranto737.workers.dev/evidence). Contract and transactions: [README](README.md#on-bnb-chain). Routing report: [docs/ROUTING-REPORT.md](docs/ROUTING-REPORT.md).

Each row is a claim, the code that makes it true, and the command that checks it. Run `bun install && forge build` first.

| Criterion               | Claim                                                                          | Code                                           | Check                                                 |
| ----------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------- | ----------------------------------------------------- |
| Network-flow coverage   | One module makes every request of the app, and each flow has a fixed host list | [`src/core/route.ts`](src/core/route.ts)       | `bun test test/flow.test.ts -t "does not list"`       |
| Network-flow coverage   | If Nym fails, the request fails                                                | [`src/core/route.ts`](src/core/route.ts)       | `bun test test/flow.test.ts -t "transport fails"`     |
| Network-flow coverage   | Each clearnet connection is listed with its reason                             | [README](README.md#network-flow-coverage)      | Read it, or open the Routing view                     |
| Routing report          | The browser refuses direct requests to every app host, and WebRTC is gone      | [`src/web/app.html`](src/web/app.html)         | `bun test test/browser -t "page policy"`              |
| Routing report          | Source address, socket list and latency come from real runs                    | [`scripts/report.ts`](scripts/report.ts)       | `bun run report`                                      |
| Routing report          | The web host gets no request once the app is open, in all five views           | [`scripts/build.ts`](scripts/build.ts)         | `bun test test/browser -t "stranger"`                 |
| End to end on BNB Chain | A report reaches the project and the answer comes back                         | [`src/core/client.ts`](src/core/client.ts)     | `bun test test/flow.test.ts -t "reaches the project"` |
| End to end on BNB Chain | The same in a real browser, with proof and a rejected forgery                  | [`src/web/`](src/web)                          | `bun test test/browser -t "stranger"`                 |
| End to end on BNB Chain | Only the owner of a contract or agent can open its inbox                       | [`Underdoor.sol`](contracts/src/Underdoor.sol) | `forge test`                                          |
| End to end on BNB Chain | Contract and agent owners open an inbox with a browser wallet                  | [`src/web/wallet.ts`](src/web/wallet.ts)       | `bun test test/browser -t "browser wallet"`           |
| End to end on BNB Chain | One lying RPC server cannot swap an inbox key                                  | [`src/core/client.ts`](src/core/client.ts)     | `bun test test/flow.test.ts -t "swaps"`               |
| End to end on BNB Chain | A server cannot hide a key change or alter an envelope                         | [`src/core/client.ts`](src/core/client.ts)     | `bun test test/flow.test.ts -t "a server"`            |
| End to end on BNB Chain | One stamp pays for one request, even after a restart                           | [`src/relay/worker.ts`](src/relay/worker.ts)   | `bun test test/flow.test.ts -t "one stamp"`           |
| End to end on BNB Chain | If a relay is down or lies, the next one posts                                 | [`src/relay/serve.ts`](src/relay/serve.ts)     | `bun test test/flow.test.ts -t "relays are down"`     |
| End to end on BNB Chain | Two AI agents report and answer over MCP, each call through its own Nym tunnel | [a real run](docs/agent-check.json)            | `bun run report:agent`                                |
| Use of the BNB stack    | A project confirms a report on BNB Attestation Service without naming it       | [`src/core/badge.ts`](src/core/badge.ts)       | `bun test test/flow.test.ts -t "confirms a report"`   |
| Use of the BNB stack    | An empty account registers an ERC-8004 agent, paid by MegaFuel                 | [`src/core/client.ts`](src/core/client.ts)     | `bun run report`                                      |

## What is not proven

- No independent audit has been done.
- `test/browser` replaces Nym with a local stand-in, so that CI does not depend on a live network. `bun run report:browser` uses the real one.
- A real Safe opened an inbox once on BSC testnet through the client code, not through the page. MetaMask opened [an inbox](https://testnet.bscscan.com/tx/0x01a6df9519c1f84fe2fb5b1c80cfe18a55e152293ef6af6c68386a3c847f22ab) on the live page once. The automated tests use a stand-in that signs the exact JSON it gets, and no other wallet product has been tried.
- Anonymity depends on Nym's own guarantees. We test routing, not the mixnet itself.
- The two-agent run over live Nym has passed once from start to end, on 24 December 2026, after earlier runs were stopped by an unstable connection.
- No outside project uses Underdoor yet.
