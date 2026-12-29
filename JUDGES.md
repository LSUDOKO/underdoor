# For judges

Live app: <https://underdoor.adoranto737.workers.dev/app>. Film and measurements: [three-minute film](https://underdoor.adoranto737.workers.dev/#film), [evidence page](https://underdoor.adoranto737.workers.dev/evidence). Contract and transactions: [README](README.md#on-bnb-chain). Routing report: [docs/ROUTING-REPORT.md](docs/ROUTING-REPORT.md).

## Verify the Nym submission

The [track brief](https://www.hackquest.io/hackathons/BNB-Privacy-Hackathon) weights network-flow coverage at 30%, routing evidence at 25%, end-to-end BNB Chain functionality at 25% and use of the BNB stack at 20%.

1. **Check the recorded run.** With Bun 1.4.4, run `bun install --frozen-lockfile` and `bun test test/evidence.test.ts test/measure.test.ts`. The first file checks the deployment, allowed hosts, flow inventory, sample counts, failures, medians, ranges and browser observations against committed data. It requires a public runner baseline. Keep personal runs redacted and separate. These checks verify internal consistency, not the origin of the data.
2. **Inspect the chain evidence.** Follow the [six recorded stories](docs/ROUTING-REPORT.md#5-transactions) from registration through the inbox and three messages to a BAS badge. The deployment uses BSC testnet, chain 97. The [raw observations](docs/routing-report.json) predate this revision.
3. **Measure independently.** In this build, the separate `/test` page makes three rounds of directory, public signing nonce, envelope and IPv4 echo requests directly, then three through Nym. The direct phase exposes your IP to the echo and RPC services. No wallet is required. The app itself never runs this direct comparison. The page compares all returned addresses, rejects invalid echo responses and checks bypass attempts. The version 2 download omits IPs, browser identity and timestamps. It replaces the earlier export format.
4. **Test a failure.** Use a harmless message in a practice inbox. In Routing, choose “Break it when my next message goes out”. Confirm the draft remains and retry. The browser suite exercises this with a local transport. To run with an installed Chromium build, set `CHROMIUM_PATH` to its executable.

## Verification index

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
- The two-agent flow completed on 24 December and [29 December 2026](https://github.com/LSUDOKO/underdoor/actions/runs/52599858555). Earlier attempts encountered unstable connections.
- No outside project uses Underdoor yet.

## Live checks on 29 December 2026

[Release measurements](docs/live-checks.json) summarize the [hosted Chromium capture](https://github.com/LSUDOKO/underdoor/actions/runs/52602515947), the [agent story](https://github.com/LSUDOKO/underdoor/actions/runs/52603067014) and the [six-story comparison](https://github.com/LSUDOKO/underdoor/actions/runs/52601930901). In that comparison all 15 sponsored envelope attempts failed. The primary relay delivered the messages. The standby could answer readiness checks through Nym but had no tBNB for delivery.

- [Browser walkthrough](https://github.com/LSUDOKO/underdoor/actions/runs/52599906243) and [two-agent test](https://github.com/LSUDOKO/underdoor/actions/runs/52599858555) ran against the primary deployment. The [redacted benchmark](docs/benchmark.json) is a separate three-round comparison on the pre-standby build.
- [Offline Chromium capture](docs/network-audit.json) includes the SHA-256 of the build with the standby. The live observer saw no unexpected requests. The earlier routing report covers the primary only.
- The standby has a separate payer and RPC, with the same hosting provider. A successful readiness response alone does not establish funded delivery. Run `bun run report:backup --write` for that check.

## Independent browser network verification

Run `bun run build && bun run report:network` after `bunx playwright install --only-shell chromium`. The default observer uses the pinned Chromium Headless Shell to isolate the app from background browser services. Set `CHROMIUM_PATH` for a different Chromium executable. The check runs the offline build with live Nym, so it does not allow a website origin. It needs internet access and sends no report. It confirms an echo response and checks browser bypass probes.

A separate Chromium process first makes a deliberate worker request to a loopback server. The observer must detect it. A fresh process then records network service events outside the app's JavaScript. Every HTTP or WebSocket request start, including redirects, must match the Nym directory or a listed secure gateway. Both must appear. The full `bun run report:browser` story also permits the website for initial assets and checks page requests to that host after startup. That command writes to BSC testnet and records a film. Use practice data only.

The observer deletes temporary NetLog files after parsing. It retains origin counts and names without paths, query strings or payloads. A clean capture covers Chromium URL requests during the run. DNS, raw socket traffic, unrelated processes and the behavior of mixnet nodes require separate evidence.

## What other builders made worth testing

[Muffle](https://github.com/KingClaszzz/muffle) and [mixbnb](https://github.com/kansensus2/mixbnb) motivated checking traffic outside the application. [Nymlane](https://github.com/beaulowo/nymlane) highlighted browser worker coverage. Underdoor uses Chromium NetLog with a separate loopback control. This is a browser observation, not an OS sandbox. [Farebox](https://github.com/edycutjong/farebox) motivated clearer separation of client and wallet traffic. Reporters use no browser wallet.

The [first independent hosted check](https://github.com/LSUDOKO/underdoor/actions/runs/52600428354) caught Chrome background traffic after a complete delivery. See the [browser limits](docs/THREAT-MODEL.md#browser-services-outside-page-policy). A [separate measurement run](https://github.com/LSUDOKO/underdoor/actions/runs/52599896793) completed all six stories but failed during aggregation because sponsored drops had no successful timing sample. The report generator now retains the failures and marks unavailable medians explicitly. The December 24 report remains historical.
