# Underdoor

**Report a security hole to a BNB Chain project without the project, our relay or any BNB Chain server learning your IP address or wallet.**

You found a bug that lets anyone empty a contract. Telling the team is the right thing to do, and it is risky. [disclose.io lists 75 confirmed legal threats](https://state.disclose.io/) against good-faith researchers between 2000 and 2026. A message from your email, your wallet or your home connection says who you are before anyone has thanked you.

With Underdoor you write the report, and the page seals it, sends it through the [Nym mixnet](https://nym.com/docs) and drops it on BNB Chain. The project reads it with its key. You come back with a code and read the answer. You need no account, no wallet and no BNB.

> Status: the contract, relay and app are built and tested on a local chain. The BSC testnet deployment and the live routing report are the next step, and this page will link to both.

## Try it

```sh
bun install
forge build
bun run test:contracts   # contract tests
bun test                 # crypto, relay and full flow on a local chain, then the page in Chrome
```

You need [Bun](https://bun.sh) 1.4, Node 22.17 or later, [Foundry](https://getfoundry.sh) and Chrome.

## How it works

```mermaid
sequenceDiagram
    participant P as Project
    participant R as Reporter
    participant N as Nym mixnet
    participant L as Relay
    participant C as Underdoor on BSC
    P->>N: Inbox key, signed by the contract owner
    N->>L: POST /inbox
    L->>C: openInbox, relay pays the gas
    R->>N: Read every inbox from two RPC servers
    R->>R: Seal the report into 4096 bytes
    R->>N: POST /drop
    N->>L: Sealed bytes from a Nym exit
    L->>C: drop, relay pays the gas
    P->>N: Download every envelope, open its own
    P->>N: Answer, in an envelope that looks the same
    R->>N: Download every envelope, open the answer
```

1. **Only the real project can open an inbox.** The contract checks that the signer is its `owner()`, holds its default admin role, or owns its ERC-8004 agent. Safe wallets work through ERC-1271. Without this check, a scammer could collect other teams' bugs.
2. **All envelopes look the same.** Reports, answers and follow-ups are each 4096 bytes and name no recipient. A watcher sees that one more envelope exists.
3. **Readers download everything.** The page fetches all inboxes and all envelopes and tries its key on each. Someone sending a report downloads the same list, so a server cannot tell senders from readers.
4. **A lying server gets caught.** The page reads from two RPC operators and stops if they differ. A swapped key would let someone else read the report, and a hidden envelope would hide an answer.
5. **You can prove it later.** Each envelope carries a salted commitment to its text. Publish the proof file and anyone can check that the text existed on that date.

## Network-flow coverage

[`src/core/route.ts`](src/core/route.ts) is the only module that makes requests. Every request names a flow, and each flow lists the hosts it may reach.

| Flow                                      | Goes to               | Route |
| ----------------------------------------- | --------------------- | ----- |
| Read project inboxes                      | Two BSC RPC operators | Nym   |
| Read envelopes, and confirm one landed    | Two BSC RPC operators | Nym   |
| Read the signing nonce of a project owner | BSC RPC               | Nym   |
| Wait for a transaction                    | BSC RPC               | Nym   |
| Drop an envelope                          | Our relay             | Nym   |
| Open an inbox                             | Our relay             | Nym   |
| Register an ERC-8004 identity             | MegaFuel              | Nym   |
| Ask which IP servers see                  | api.ipify.org         | Nym   |

These connections do not use the mixnet:

| Connection                               | Why                                                       | What it reveals                       |
| ---------------------------------------- | --------------------------------------------------------- | ------------------------------------- |
| Nym's directory, `validator.nymtech.net` | The tunnel needs a map before it can start                | That you use Nym                      |
| The Nym entry gateway                    | It carries your encrypted packets in                      | Your IP address, not the destination  |
| Loading the page                         | A browser has to fetch it first. A local copy avoids this | That you opened Underdoor             |
| A project owner's wallet extension       | Extensions run outside the page. Reporters never use one  | That the owner, who is public, signed |

The relay is a server, not a visitor. It talks to a BSC RPC server directly to check and post transactions. That server sees Cloudflare's address and the sealed bytes that become public anyway.

## Routing report

`bun run report` plays the whole story on BSC testnet twice, through Nym and directly, and writes `docs/ROUTING-REPORT.md` with source addresses, every TCP socket opened, and latency for each flow. It fails if an app host was contacted directly.

`bun run report:browser` opens the built page in Chrome over the real mixnet. In the [saved run](docs/browser-check.json) the echo service saw a Nym exit. The script compares it with the real direct address and saves a stand-in, `203.0.113.7`, so the file does not reveal who ran it. Chrome contacted two hosts only: Nym's directory and an entry gateway.

There is no clearnet fallback. Two things enforce that:

- **In code:** when Nym fails, the request fails. [`test/flow.test.ts`](test/flow.test.ts) checks that nothing else is tried.
- **In the browser:** the page policy allows only Nym's directory and WebSockets on port 9001, which Nym gateways use. The Routing view has a "Try to leak" button that sends plain requests to each app host and shows the browser refusing them. [`test/browser/app.test.ts`](test/browser/app.test.ts) checks this in Chrome.

## Use of the BNB stack

| Part                       | What it does here                                                 | Without it                                        |
| -------------------------- | ----------------------------------------------------------------- | ------------------------------------------------- |
| BNB Smart Chain            | Holds inbox keys and envelopes that no one can delete or backdate | The relay could drop or reorder reports in secret |
| ERC-8004 identity registry | Lets an AI agent's owner open a verified inbox                    | Agents have no `owner()` to check                 |
| MegaFuel                   | Pays for an identity from an empty account                        | Trying Underdoor would need test BNB              |

## Limits

- Loading the page is a normal connection. Your provider can see that you opened it.
- The relay can refuse to post an envelope. `drop` is open to everyone, so you can post through another account, and the page checks the chain instead of trusting the relay.
- Underdoor cannot hide what you write. Leave out details only you would know.
- Envelopes stay on chain for good. Their X25519 encryption is not safe against a future quantum computer.
- Each visit downloads every envelope ever sent. That suits thousands, not millions.
- Reports sent in one page session leave through the same Nym exit, so the relay could link them. Reload between reports.
- A proof shows the text and the date. It does not show who wrote it, or that the project could open it.
- The stamp slows spam down. It does not stop someone with a lot of hardware.
- A contract with no owner or admin cannot open an inbox.
- A bounty paid to a public address can be traced like any other payment.

[docs/THREAT-MODEL.md](docs/THREAT-MODEL.md) goes through each attacker.

## Related work

[Hush Line](https://hushline.app) takes anonymous tips for any organisation and works over Tor. [DeadDrop](https://www.sileiren.com/DeadDrop_preprint.pdf) is a research design for telling contract authors about bugs. Underdoor adds a check that the inbox belongs to the contract's owner, a gas-free on-chain record on BNB Chain, and Nym routing that anyone can test.

## Repository

| Path                      | Contents                                                       |
| ------------------------- | -------------------------------------------------------------- |
| [`contracts/`](contracts) | The contract and its Foundry tests                             |
| [`src/core/`](src/core)   | Sealing, stamps, routing, chain client                         |
| [`src/relay/`](src/relay) | Cloudflare Worker that pays the gas                            |
| [`src/web/`](src/web)     | The page                                                       |
| [`scripts/`](scripts)     | Build, deploy, Nym exit test, routing report                   |
| [`JUDGES.md`](JUDGES.md)  | Each claim, the code behind it, and the command that checks it |

MIT licensed.
