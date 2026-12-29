<p align="center">
  <img src="docs/brand/icon.png" alt="Underdoor logo: a letter U with one end loose, a golden dot" width="128">
</p>

<h1 align="center">Underdoor</h1>

<p align="center">
  <b>Report a security hole to a BNB Chain project without giving yourself away.</b><br>
  Sealed in your browser. Carried by the Nym mixnet. Kept on BNB Chain.
</p>

<p align="center">
  <img alt="Network: Nym mix-fetch" src="https://img.shields.io/badge/network-Nym%20mix--fetch-17453f?style=for-the-badge&labelColor=060d0c">
  <img alt="Chain: BSC testnet, verified" src="https://img.shields.io/badge/BSC%20testnet-verified-ffc93c?style=for-the-badge&labelColor=060d0c">
  <img alt="Tests: 85 passing" src="https://img.shields.io/badge/tests-85%20passing-3f8a7d?style=for-the-badge&labelColor=060d0c">
  <img alt="Licence: MIT" src="https://img.shields.io/badge/licence-MIT-0f322e?style=for-the-badge&labelColor=060d0c">
</p>

<p align="center">
  <a href="https://underdoor.adoranto737.workers.dev"><b>Website</b></a> ·
  <a href="https://underdoor.adoranto737.workers.dev/app#inbox"><b>Try the app</b></a> ·
  <a href="https://underdoor.adoranto737.workers.dev/evidence">Evidence</a> ·
  <a href="docs/ROUTING-REPORT.md">Routing report</a> ·
  <a href="docs/THREAT-MODEL.md">Threat model</a> ·
  <a href="JUDGES.md">For judges</a>
</p>

<p align="center">
  <a href="https://underdoor.adoranto737.workers.dev"><img src="docs/brand/banner.jpg" alt="Underdoor. Report a hole. Stay unknown." width="100%"></a>
</p>

Built for the [BNB Privacy Hackathon](https://www.hackquest.io/hackathons/BNB-Privacy-Hackathon), Nym track.

[Verify the recorded results](JUDGES.md#verify-the-nym-submission) with `bun test test/evidence.test.ts test/measure.test.ts` after installing dependencies. This checks the saved measurements locally without contacting the chain or an IP echo service.

## See it work

<p align="center">
  <a href="https://underdoor.adoranto737.workers.dev"><img src="docs/demo.webp" alt="A report is written, sealed and sent, the project answers and confirms it in public, and the stranger reads the answer" width="100%"></a><br>
  <sub>Watch the <a href="https://underdoor.adoranto737.workers.dev/#film">three-minute film with captions and chapters</a>. The animation above shows an earlier run. The screens were captured on the live site on 24 December 2026, over the real Nym mixnet and BSC testnet, the waits are cut, and it plays 1.5 times faster here. <a href="docs/browser-check.json">Data of an earlier full run</a>.</sub>
</p>

**Try it free, without a wallet.** Open [the project inbox](https://underdoor.adoranto737.workers.dev/app#inbox), choose "Open a practice inbox", and send yourself a report.

## In one minute

**The problem.** You found a bug that lets anyone empty a contract. Telling the team is the right thing to do, and it is risky.

| What happened to people who told                                                                                                                                                    | Source                                                                                                                        |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| **75 confirmed legal threats** against people who reported security holes in good faith, 2000 to 2026                                                                               | [disclose.io](https://state.disclose.io/)                                                                                     |
| **60%** of 414 researchers named legal action as a reason they might not work with a vendor (2016)                                                                                  | [NTIA working group](https://www.ntia.gov/files/ntia/publications/2016_ntia_a_a_vulnerability_disclosure_insights_report.pdf) |
| Malta: students **emailed** a company about holes in its app, and its founder told the police. Four were arrested. Three students and a lecturer were charged, and pardoned in 2025 | [Times of Malta](https://timesofmalta.com/article/pardon-issued-students-lecturer-ethical-hacking-case.1112315)               |
| Crypto: researchers told IOTA about a flaw in private. The exchange ended with vague legal threats from one founder                                                                 | [IEEE Spectrum](https://spectrum.ieee.org/cryptographers-urge-users-and-researchers-to-abandon-iota-after-leaked-emails)      |
| A wallet does not hide you: the server that takes your transaction receives your **IP address together with your wallet address**                                                   | [Consensys](https://consensys.com/blog/privacy-policy-update)                                                                 |

**What Underdoor does.** You write the report. The page seals it with the project's key, sends it through the [Nym mixnet](https://nym.com/docs) and drops it on BNB Chain. The project opens it and answers. You come back with a code and read the answer. You need no account, no wallet and no BNB.

**What makes it different.** Three things together. The tools we compared ([related work](#related-work)) have some of them, not all:

1. **The inbox is real.** The contract on BNB Chain asks the target who owns it. A scammer cannot collect other teams' bugs.
2. **The network is covered too.** Encryption hides what you say. Nym hides that it was you. There is no direct route to fall back to.
3. **The record belongs to nobody.** A report cannot be deleted, changed or given another date, not even by us. If a project says nobody told it, publish the proof.

| Claim                                         | Measured result                                           | Check it                                 |
| --------------------------------------------- | --------------------------------------------------------- | ---------------------------------------- |
| Every request of the app goes through Nym     | 11 of 11 kinds, 249 requests in the last report, 0 failed | [Report](docs/ROUTING-REPORT.md)         |
| Servers do not see your address               | They saw `217.118.194.69`. The machine was `20.80.174.41` | [Report](docs/ROUTING-REPORT.md)         |
| The page cannot go around Nym                 | Chrome refused 9 of 9 attempts on the live site           | [Browser check](docs/browser-check.json) |
| The web host does not notice when you send    | 0 requests to it once the app is open                     | [Browser check](docs/browser-check.json) |
| Reports, answers and follow-ups look the same | 1,792 bytes each, no recipient, no account of the writer  | [Transactions](#on-bnb-chain)            |
| It works from start to finish on BSC testnet  | Report, answer, reply and public badge in 128 seconds     | [Transactions](#on-bnb-chain)            |
| The code is tested                            | 16 contract, 38 core, flow and agent, 19 browser tests    | [CI](.github/workflows/ci.yml)           |

## How the judging criteria are met

| Criterion               | Weight | Short answer                                                                                      | Details                        |
| ----------------------- | ------ | ------------------------------------------------------------------------------------------------- | ------------------------------ |
| Network-flow coverage   | 30     | Every request the app makes. The connections that cannot use Nym are listed with what they reveal | [Read](#network-flow-coverage) |
| Routing report          | 25     | Source address, sockets, leak attempts and latency from real runs, repeatable with one command    | [Read](#routing-report)        |
| End to end on BNB Chain | 25     | Verified contract, five linked transactions, and an app anyone can use now                        | [Read](#on-bnb-chain)          |
| Use of the BNB stack    | 20     | BSC, ERC-8004 and MegaFuel, each doing something the app needs                                    | [Read](#use-of-the-bnb-stack)  |

[JUDGES.md](JUDGES.md) names the code and the command behind each claim.

## Screens

|                                                                                                                                         |                                                                                                                                                 |
| --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| ![Writing a report in three steps](docs/screens/report.webp)<br>**Write.** Three steps, and the form shows who learns what.             | ![The return code, shown after sending](docs/screens/sent.webp)<br>**Keep the code.** It is the only way back to the answer.                    |
| ![A project reading a report and answering it](docs/screens/inbox.webp)<br>**Read and answer.** The project's key opens it in the page. | ![The answer and a public badge, signed by the owner](docs/screens/badge.webp)<br>**Get the badge.** The owner signs that the report was valid. |

<sub>Taken by the browser tests on a local chain, with a stand-in for Nym. The recording above and the evidence page use the real one.</sub>

## How it works

```mermaid
sequenceDiagram
    participant P as Project
    participant R as Reporter
    participant N as Nym mixnet
    participant L as Relay
    participant M as MegaFuel
    participant C as Underdoor on BSC
    P->>N: Inbox key, signed by the contract owner
    N->>L: POST /inbox
    L->>C: openInbox, relay pays the gas
    R->>N: Read every inbox from two RPC servers
    R->>R: Seal the report into 1792 bytes
    R->>N: Transaction of a new, empty account
    N->>M: Sealed bytes from a Nym exit
    M->>C: drop, MegaFuel pays the gas
    P->>N: Download every envelope, open its own
    P->>N: Answer, in an envelope that looks the same
    R->>N: Download every envelope, open the answer
```

1. **Only the real project can open an inbox.** The contract checks that the signer is its `owner()`, holds its default admin role, or owns its ERC-8004 agent. Contract wallets such as a Safe sign through ERC-1271. Without this check, a scammer could collect other teams' bugs.
2. **All envelopes look the same.** Reports, answers and follow-ups are each 1792 bytes, and name no recipient. Each comes from an account that was made for it and never used again, or from our relay when MegaFuel does not pay. A watcher sees that one more envelope exists.
3. **Readers download everything.** The page fetches all inboxes and all envelopes that did not ship with it, and tries its key on each. Someone sending a report downloads the same list, so a server cannot tell senders from readers.
4. **A lying server gets caught.** The page reads inboxes and envelopes from two RPC operators and compares them. It stops when a key or an envelope differs, and it ignores entries that only one of them shows.
5. **You can prove it later.** Each envelope carries a salted commitment to its text. Publish the proof file and anyone can check that the text existed on that date.

### Get credit without giving your name

When a report was valid and is fixed, the project can say so in public. "Confirm: valid and fixed" in its inbox publishes a badge on [BNB Attestation Service](https://doc.bas.io), signed by the owner, paid by our relay.

- The badge names the project, not the report. It holds a hash of the envelope's commitment and a random salt.
- The salt goes to the reporter in a sealed envelope that looks like any other. The reporter can keep it, or save a badge file and show it.
- Anyone can drop the badge file into "Prove a report". The page checks the badge on two servers, and that the signer controls the project.
- The project cannot take a badge back. The page asks who controls the project now, so it stops accepting a badge once the project has a new owner.

The [schema](https://www.testnet.bascan.io/schema/0x0612daba59b1186a2b615cad58ab2f9b3fac57c12eec36a76f1850893da7712a) is registered on BSC testnet, and [this](https://www.testnet.bascan.io/attestation/0x1e82fcdf596d1fdb64ade92abc6f700ace00161a029705d162f132193abe3322) is a real badge.

### Let your AI agent do it

AI agents find holes now, and agents on BNB Chain have an identity that others can report to. [`src/agent/mcp.ts`](src/agent/mcp.ts) is an MCP server that gives an agent both sides of Underdoor:

```sh
git clone https://github.com/LSUDOKO/underdoor && cd underdoor && bun install
claude mcp add underdoor -- node --experimental-strip-types --no-warnings "$PWD/src/agent/mcp.ts"
```

| Tool              | What it does                                                          |
| ----------------- | --------------------------------------------------------------------- |
| `find_projects`   | Downloads the whole list and searches it on this computer             |
| `new_return_code` | Makes the code that opens the answers, before anything is sent        |
| `report_hole`     | Seals a report, sends it, returns a proof file                        |
| `read_letters`    | Opens the answers for a return code, or the reports for an inbox code |
| `answer_letter`   | Seals an answer, for either side                                      |

Each call runs in a process of its own with a new Nym identity and a random exit. The answer names every host it reached through Nym. `bun run report:agent` lets two agents talk over the real network. In [the recorded run](docs/agent-check.json) one agent found a project, reported a hole, and read the answer, in five calls of 28 to 123 seconds each.

Nym hides the agent's address. It does not hide the report from the company that runs the model. Use a local model if that matters.

### Hear about new letters

`bun run watch` asks for an inbox code or a return code, looks about every 15 minutes, and shows a notification when a letter arrives. Each look goes through a new Nym tunnel and downloads everything, so no server learns whose inbox it is. The alert stays on your computer and says that something came, not what. A message to a chat or mail service would be a connection outside Nym, so there is none.

### Keep an offline copy

[`underdoor-offline.html`](https://underdoor.adoranto737.workers.dev/offline) is the whole app in one file, Nym included. Open it from your disk and no web host learns that you use Underdoor. The first download still shows your address, so fetch it with Tor Browser or get it from someone else, and compare its SHA-256 with [docs/offline.json](docs/offline.json). `bun run build` makes the same file from this source, byte for byte, and a test keeps the fingerprint current.

### Put it on your own site

After opening an inbox, a project gets a link and a ready `security.txt`:

```
Contact: https://underdoor.adoranto737.workers.dev/app#report/0x…   a contract
Contact: https://underdoor.adoranto737.workers.dev/app#report/3434  an ERC-8004 agent
```

The link chooses the project in the form, but only from the list that BNB Chain vouches for. The part after `#` stays in the browser, so our web host does not learn which project a visitor came for.

## Network-flow coverage

The page sends everything with Nym's [`mix-fetch`](https://www.npmjs.com/package/@nymproject/mix-fetch), and [`src/core/route.ts`](src/core/route.ts) is the only module that calls it. Every request names a flow, and each flow lists the hosts it may reach.

| Flow                                      | Goes to               | Route |
| ----------------------------------------- | --------------------- | ----- |
| Read project inboxes                      | Two BSC RPC operators | Nym   |
| Read envelopes, and confirm one landed    | Two BSC RPC operators | Nym   |
| Read the signing nonce of a project owner | BSC RPC               | Nym   |
| Wait for a transaction                    | BSC RPC               | Nym   |
| Drop an envelope                          | MegaFuel              | Nym   |
| Drop it when MegaFuel does not pay        | Primary and standby   | Nym   |
| Open an inbox                             | Primary and standby   | Nym   |
| Publish a badge                           | Primary and standby   | Nym   |
| Check a badge                             | Two BSC RPC operators | Nym   |
| Register an ERC-8004 identity             | MegaFuel              | Nym   |
| Ask which IP servers see                  | api.ipify.org         | Nym   |

These connections do not use the mixnet:

| Connection                           | Host                                                                     | When                                                            | What it reveals                                                       |
| ------------------------------------ | ------------------------------------------------------------------------ | --------------------------------------------------------------- | --------------------------------------------------------------------- |
| Load the page                        | The web host                                                             | Once, before Nym can start. The offline copy avoids it          | Your IP address, and that you opened Underdoor                        |
| Read Nym's directory                 | `validator.nymtech.net`                                                  | When Nym starts, and now and then after that                    | Your IP address, and that you use Nym                                 |
| Carry the encrypted packets into Nym | One Nym entry gateway                                                    | All the time while the page is open                             | Your IP address and packet timing. Not the destination or the content |
| The project owner's wallet extension | Chosen by the wallet                                                     | Only when an owner signs with a browser wallet                  | That the owner, who is public, signed                                 |
| The relays post to BNB Chain         | `bsc-testnet-rpc.publicnode.com` and `bsc-testnet-dataseed.bnbchain.org` | For inboxes, badges, backup readiness and unsponsored envelopes | Cloudflare's address, and bytes that become public anyway             |

That is the whole list. [`src/core/connections.ts`](src/core/connections.ts) holds it once, with what every server learns. The app, the report and [connections.json](https://underdoor.adoranto737.workers.dev/data/connections.json) read it from there. The Routing view can save it together with every request your own tab made.

## Routing report

**Measure it yourself:** the [test page](https://underdoor.adoranto737.workers.dev/test) takes a minute. It shows the address servers see with and without Nym, times the same requests both ways, tries to get around Nym, and saves the result without your own address in it.

[docs/ROUTING-REPORT.md](docs/ROUTING-REPORT.md) is the full report. `bun run report` plays the whole story three times through Nym and three times directly, and writes it.

- **Source IP:** through Nym, the echo service saw `217.118.194.69` and `185.100.86.129`. Directly, it saw `20.80.174.41`, the machine's own address.
- **Bypass check:** Node reported every TCP and UDP socket. Until the direct run, the script allows only Nym's directory and gateways, and stops at any other host.
- **Latency:** the report compares every flow with and without Nym. Over 249 requests, reading envelopes goes from 0.1 s to 0.8 s, and dropping one from 0.7 s to 2.2 s. The first request to each server is slower, with a median of 8.1 s. Nym's speed varies: in one run in Chrome on the same day, dropping an envelope took 9.1 s. The [evidence page](https://underdoor.adoranto737.workers.dev/evidence) shows both.

`bun run report:browser` plays the same story in Chrome on the published page and records every host Chrome contacts: [result](docs/browser-check.json), [screenshot](docs/browser-check.png).

Both ran on GitHub machines, which are thrown away afterwards, so the files show both addresses. On your own computer the scripts replace yours.

There is no clearnet fallback. To see it, press "Break Nym now" in the Routing view, or break it at the moment your report goes out. Two things enforce it:

- **In code:** when Nym fails, the request fails. [`test/flow.test.ts`](test/flow.test.ts) checks that nothing else is tried.
- **In the browser:** before Nym starts, the page reads the list of gateways from Nym's directory and limits its own security policy to those hosts. The page cannot undo it. It also removes WebRTC, which that policy does not cover and which would show your address. The "Try to leak" button in the Routing view tries every app host with plain requests and WebSockets, and checks that WebRTC is gone. [`test/browser/app.test.ts`](test/browser/app.test.ts) checks this in Chrome.

## On BNB Chain

The contract is at [`0xc0b80e76efbff43f5e6a6fca3d40030dadccd050`](https://testnet.bscscan.com/address/0xc0b80e76efbff43f5e6a6fca3d40030dadccd050) on BSC testnet, with its [source verified on Sourcify](https://repo.sourcify.dev/97/0xC0b80E76EFBFf43f5E6A6fca3D40030dAdccd050).

This is the first story of the [routing report](docs/ROUTING-REPORT.md). It ran through Nym on a GitHub machine and took 128 seconds, tunnel start excluded:

| Step                                                                             | Transaction                                                                                                                                            |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| An empty account registers ERC-8004 agent 3434. Gas price zero, paid by MegaFuel | [0x72fa…8da4](https://testnet.bscscan.com/tx/0x72faeb8156934b15b8f1921c69d6e079f83cc79c4b0bd45606755ab2a8b68da4)                                       |
| The agent's owner opens an inbox                                                 | [0xf257…34b6](https://testnet.bscscan.com/tx/0xf257ab61b52847e8bd75bea16ced400184847c18134c22a1dec4f1a5756934b6)                                       |
| A stranger drops a report                                                        | [0xbf46…bb5d](https://testnet.bscscan.com/tx/0xbf466c8e8def12f72d3431398228a296c6015f8b47ed4e512ca006e1a0ecbb5d)                                       |
| The project answers                                                              | [0x51fa…b227](https://testnet.bscscan.com/tx/0x51fa21219936745b1747a554eb20c49256ce0f680775c289814076652946b227)                                       |
| The stranger writes back                                                         | [0xfeff…daf6](https://testnet.bscscan.com/tx/0xfeff8af11721d9ff006f71d4f3cef37b0dbdd855fe37eefb381f72d399a4daf6)                                       |
| The project confirms the report: valid and fixed                                 | [0xccc9…abe2](https://www.testnet.bascan.io/attestation/0xccc9ea398def4cd96553156f5f5ee00c9a737139047abf25c37e20bab585abe2) on BNB Attestation Service |

The report, the answer and the reply have the same size and shape, and nothing in them says which one is the report. MegaFuel paid for the first two, each from an account that was never used before. The script sends the third through our relay on purpose, to test the way out when MegaFuel does not pay.

Ordinary contracts work too. The owner of [this example contract](https://testnet.bscscan.com/address/0xe275155d7f3588cf7b6c1f2100dc209025499385) opened [its inbox](https://testnet.bscscan.com/tx/0xfff262d5ff27e889dc9722853649c8e19436e69d6b1c6ffba53d3a7fb8b9a065).

It works on a phone. A real iPhone 16 with iOS 27 [connected through Nym](docs/screens/iphone.png) in Safari on the live page and opened [a practice inbox](https://testnet.bscscan.com/tx/0xb5f5f7cb19af22d6800f1cf5929e3d7bfa374a514a89cd003202df46e01a1309).

MetaMask works on the live page. The owner of [this contract](https://testnet.bscscan.com/address/0x2662FE11f77dA618A53b3f61b549e3F939942a7F) signed one message with it, and [the inbox](https://testnet.bscscan.com/tx/0x01a6df9519c1f84fe2fb5b1c80cfe18a55e152293ef6af6c68386a3c847f22ab) was open. The owner sent no transaction and paid nothing.

Teams with a multisig can use it as well. A [2-of-2 Safe 1.4.1](https://testnet.bscscan.com/address/0x6CFf30AF031051b9A21D168D47f0e3465670f157) that owns a contract opened [its inbox](https://testnet.bscscan.com/tx/0x11254feb36c5ca48fd94ba6dc68560b102d424244ed0bcb0fc77b2d8d6cf2ffc). With one signature the relay refused it, with both it went through. The Safe and the example contract used the client code directly, not the page. On the page, the owner signs with a browser wallet, one signature.

## Use of the BNB stack

| Part                       | What it does here                                                                                                                                                                                                      | Without it                                                        |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| BNB Smart Chain            | Holds inbox keys and envelopes that no one can delete or backdate                                                                                                                                                      | The relay could drop or reorder reports in secret                 |
| ERC-8004 identity registry | Lets an AI agent's owner open a verified inbox. The agent's card names Underdoor as its `security` service                                                                                                             | Agents have no `owner()` to check                                 |
| BNB Attestation Service    | Holds badges that say a report was valid and is fixed                                                                                                                                                                  | Reporters would have to choose between credit and staying unknown |
| MegaFuel                   | Pays for envelopes and for practice identities. A policy with a small deposit sponsors `drop` on our contract, so a report comes from a new, empty account and not from a server of ours. `bun run sponsor` sets it up | Our relay would have to post every report                         |

## Limits

- The page leaves Nym through one of 9 exits that we tested, at random. Anyone can read the list. `bun run exits` tests a new sample and rewrites it.
- Loading the page is a normal connection. Your provider can see that you opened it. The offline copy avoids that after one download.
- MegaFuel takes transactions of up to 2,048 bytes. That sets the envelope size, and with it the length of a report: about 2,500 letters, because text is compressed first. Longer ones continue in a follow-up.
- A Safe can open an inbox but cannot publish a badge, because the relay takes one plain signature for badges.
- MegaFuel does not check stamps before it pays, so its budget can be drained. Then our relay posts envelopes. If both refuse, `drop` is open to everyone.
- Underdoor cannot hide what you write. Leave out details only you would know.
- Envelopes stay on chain for good. Their X25519 encryption is not safe against a future quantum computer.
- Each visit downloads every envelope that is newer than the app. The older ones ship with it, the same for everyone, and two servers confirm them by hash. That suits thousands, not millions.
- Each task after a send takes a new Nym exit, which adds 10 to 25 seconds. Nym cannot do this in a running page, so we [patched 12 lines](patches) of its tunnel package.
- A proof shows the text and the date. It does not show who wrote it, or that the project could open it.
- The stamp slows spam down. It does not stop someone with a lot of hardware.
- A contract with no owner or admin cannot open an inbox.
- A bounty paid to a public address can be traced like any other payment.

[docs/THREAT-MODEL.md](docs/THREAT-MODEL.md) goes through each attacker.

## Related work

[Hush Line](https://hushline.app) takes anonymous tips for any organisation and works over Tor. [DeadDrop](https://www.sileiren.com/DeadDrop_preprint.pdf) is a research design for telling contract authors about bugs. Underdoor adds a check that the inbox belongs to the contract's owner, a gas-free on-chain record on BNB Chain, and Nym routing that anyone can test.

## Run it yourself

```sh
bun install
forge build
bun run test:contracts   # contract tests
bun test                 # crypto, relay and full flow on a local chain, then the app and pages in Chrome
bun run report           # the routing report, over the real mixnet
bun run report:browser   # the same story in Chrome on the live site
```

You need [Bun](https://bun.sh) 1.4, Node 22.17 or later, [Foundry](https://getfoundry.sh) and Chrome.

### Standby relay on BSC testnet

The primary and standby run as separate Workers with different payer accounts, Durable Objects and RPC providers. Both depend on Cloudflare. After primary failure, the client checks the standby's `/ready` endpoint through the same Nym flow before sending any body. The check requires chain 97, contract code at the expected address and a balance covering two maximum gas limits at the current gas price. It cannot guarantee inclusion. The client checks the chain after submission.

- `bun run report:backup` checks the standby over Nym. Exit 2 means the deployment responded but is not ready.
- `bun run report:backup --write` also submits one disposable sealed test message when funded and waits for confirmation.
- `bun run deploy:backup` updates the existing standby. For a new instance, pass `--secrets-file` with a private, untracked JSON file holding a separate testnet-only `RELAY_KEY`. Never reuse a payer across Workers.

### Run a backup relay

When MegaFuel does not pay, a relay does, and only relays pay for inboxes and badges. One relay is one party that can say no. The app takes a list, and moves on when a relay is down, refuses, or claims a post that the chain does not show.

```sh
RELAY_KEY=0x… bun run relay   # the same code as ours, on any computer with Bun
```

Use a new account that holds a little tBNB and nothing else. Put HTTPS in front of it, turn off the access log there, and add its address to `RELAYS` in [`src/core/config.ts`](src/core/config.ts). Today the list holds one relay, ours. A second one helps only if somebody else runs it.

## Repository

| Path                            | Contents                                                            |
| ------------------------------- | ------------------------------------------------------------------- |
| [`contracts/`](contracts)       | The contract and its Foundry tests                                  |
| [`src/core/`](src/core)         | Sealing, stamps, routing, chain client                              |
| [`src/relay/`](src/relay)       | Pays the gas. Runs on Cloudflare, or on any computer with Bun       |
| [`src/agent/`](src/agent)       | The MCP server for AI agents, and the watcher                       |
| [`src/web/`](src/web)           | The app, one page with five views                                   |
| [`src/web/site/`](src/web/site) | The public pages, written at build time from the reports in `docs/` |
| [`scripts/`](scripts)           | Build, deploy, Nym exit test, routing report                        |
| [`docs/brand/`](docs/brand)     | Logo, pictures and the prompts behind them                          |
| [`JUDGES.md`](JUDGES.md)        | Each claim, the code behind it, and the command that checks it      |

BNB Chain and Nym are trademarks of their owners. Underdoor uses their networks and is not endorsed by either.

MIT licensed.
