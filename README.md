# Underdoor

**Report a security hole to a BNB Chain project without the project, our relay or any BNB Chain server learning your IP address or wallet.**

You found a bug that lets anyone empty a contract. Telling the team is the right thing to do, and it is risky. [disclose.io lists 75 confirmed legal threats](https://state.disclose.io/) against good-faith researchers between 2000 and 2026. A message from your email, your wallet or your home connection says who you are before anyone has thanked you.

With Underdoor you write the report, and the page seals it, sends it through the [Nym mixnet](https://nym.com/docs) and drops it on BNB Chain. The project reads it with its key. You come back with a code and read the answer. You need no account, no wallet and no BNB.

**[Open Underdoor](https://underdoor.adoranto737.workers.dev)** on BSC testnet. Go to Project inbox, open a practice inbox, and send yourself a report. It is free.

## Run it yourself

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

1. **Only the real project can open an inbox.** The contract checks that the signer is its `owner()`, holds its default admin role, or owns its ERC-8004 agent. Contract wallets such as a Safe sign through ERC-1271. Without this check, a scammer could collect other teams' bugs.
2. **All envelopes look the same.** Reports, answers and follow-ups are each 4096 bytes and name no recipient. A watcher sees that one more envelope exists.
3. **Readers download everything.** The page fetches all inboxes and all envelopes and tries its key on each. Someone sending a report downloads the same list, so a server cannot tell senders from readers.
4. **A lying server gets caught.** The page reads inboxes and envelopes from two RPC operators and compares them. It stops when a key or an envelope differs, and it ignores entries that only one of them shows.
5. **You can prove it later.** Each envelope carries a salted commitment to its text. Publish the proof file and anyone can check that the text existed on that date.

## On BNB Chain

The contract is at [`0xabb11f689fe030bb5797fa84e4dd0827ec99aa81`](https://testnet.bscscan.com/address/0xabb11f689fe030bb5797fa84e4dd0827ec99aa81) on BSC testnet, with its [source verified on Sourcify](https://repo.sourcify.dev/97/0xAbb11F689FE030bb5797Fa84e4DD0827eC99aA81). This is the first story of the [routing report](docs/ROUTING-REPORT.md). It ran through Nym on a GitHub machine and took 111 seconds, tunnel start excluded:

| Step                                                                             | Transaction                                                                                                      |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| An empty account registers ERC-8004 agent 3404. Gas price zero, paid by MegaFuel | [0xad74…a5ab](https://testnet.bscscan.com/tx/0xad7443fa30c1e39816ffd317f3abd36fb2e5a842d604e1f2d718bcc0d1a4a5ab) |
| The agent's owner opens an inbox                                                 | [0xedd5…03ec](https://testnet.bscscan.com/tx/0xedd5250698c57d83c29453106f0ce6cfd952e7a336e39852f335925ff9ae03ec) |
| A stranger drops a report                                                        | [0xcebc…dc45](https://testnet.bscscan.com/tx/0xcebc71945fb77cb764b99973b90180296f7eb7e3d5213739e44c004f41f4dc45) |
| The project answers                                                              | [0x7d09…00d7](https://testnet.bscscan.com/tx/0x7d094ee2029d90aa15e93968abb1fc5bbcf99c5b1970c7a98e6643da39ec00d7) |
| The stranger writes back                                                         | [0x4889…4923](https://testnet.bscscan.com/tx/0x488906dd324b473da9eda3c35f3eb2fcf7e60a889b2a02c4654445f8689b4923) |

The last three transactions have the same sender, size and shape. Nothing in them says which one is the report.

Ordinary contracts work too. The owner of [this example contract](https://testnet.bscscan.com/address/0xbd96c4ae87a945941a42548adf076fbe7c14eb8d) opened [its inbox](https://testnet.bscscan.com/tx/0x00364fdc078b413d990604add5c06ad777aef67eb17d65c50e06df7ff9e46e76) on the live page. A scripted wallet signed, using the same calls a browser extension answers.

Teams with a multisig can use it as well. A [2-of-2 Safe 1.4.1](https://testnet.bscscan.com/address/0x2A18b186fC61Be59A5072dEfcAB7977787791a0B) that owns a contract opened [its inbox](https://testnet.bscscan.com/tx/0x952852abd8e133960cc02cf8a73caef56fd7fd2f2839990f4d98ae4d279c90c5). With one signature the relay refused it, with both it went through. This used the client code directly, because the page only asks for one wallet signature.

## Network-flow coverage

The page sends everything with Nym's [`mix-fetch`](https://www.npmjs.com/package/@nymproject/mix-fetch), and [`src/core/route.ts`](src/core/route.ts) is the only module that calls it. Every request names a flow, and each flow lists the hosts it may reach.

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

| Connection                                    | Why                                                                                        | What it reveals                                                  |
| --------------------------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| Nym's directory, `validator.nymtech.net`      | The tunnel needs a map, and refreshes it now and then. The page reads which gateways exist | That you use Nym                                                 |
| The Nym entry gateway                         | It carries your encrypted packets in                                                       | Your IP address, not the destination                             |
| Loading the page                              | A browser has to fetch it first. A local copy avoids this                                  | That you opened Underdoor                                        |
| A project owner's wallet extension            | Extensions run outside the page. Reporters never use one                                   | That the owner, who is public, signed                            |
| Our relay to `bsc-testnet-rpc.publicnode.com` | It is a server. It checks and posts transactions there                                     | Cloudflare's address, and sealed bytes that become public anyway |

## Routing report

[docs/ROUTING-REPORT.md](docs/ROUTING-REPORT.md) is the full report. `bun run report` plays the whole story three times through Nym and three times directly, and writes it.

- **Source IP:** through Nym, the echo service saw `185.243.217.180` and `172.245.232.60`. Directly, it saw `52.183.219.49`, the machine's own address.
- **Bypass check:** Node reported every TCP and UDP socket. Until the direct run, the script allows only Nym's directory and gateways, and stops at any other host.
- **Latency:** the report compares every flow with and without Nym. Over 191 requests, reading envelopes goes from 0.1 s to 1.0 s, and dropping one from 0.3 s to 2.2 s. The first request to each server is slower, with a median of 8.3 s.

`bun run report:browser` plays the same story in Chrome on the published page and records every host Chrome contacts: [result](docs/browser-check.json), [screenshot](docs/browser-check.png).

Both ran on GitHub machines, which are thrown away afterwards, so the files show both addresses. On your own computer the scripts replace yours.

There is no clearnet fallback. Two things enforce that:

- **In code:** when Nym fails, the request fails. [`test/flow.test.ts`](test/flow.test.ts) checks that nothing else is tried.
- **In the browser:** before Nym starts, the page reads the list of gateways from Nym's directory and limits its own security policy to those hosts. The page cannot undo it. It also removes WebRTC, which that policy does not cover and which would show your address. The "Try to leak" button in the Routing view tries every app host with plain requests and WebSockets, and checks that WebRTC is gone. [`test/browser/app.test.ts`](test/browser/app.test.ts) checks this in Chrome.

## Use of the BNB stack

| Part                       | What it does here                                                                                                                                                                               | Without it                                        |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| BNB Smart Chain            | Holds inbox keys and envelopes that no one can delete or backdate                                                                                                                               | The relay could drop or reorder reports in secret |
| ERC-8004 identity registry | Lets an AI agent's owner open a verified inbox. The agent's card names Underdoor as its `security` service                                                                                      | Agents have no `owner()` to check                 |
| MegaFuel                   | Pays for an identity from an empty account. It sponsors only contracts with a registered policy. Asked about ours, it answers `sponsorable: false`, so our relay pays for inboxes and envelopes | Trying Underdoor would need test BNB              |

## Limits

- The page leaves Nym through one of 8 exits that we tested, at random. Anyone can read the list. `bun run exits` tests a new sample and rewrites it.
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
