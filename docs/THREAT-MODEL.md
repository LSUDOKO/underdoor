# Threat model

Underdoor protects one thing first: the link between a report and the person who sent it. It protects the content of the report second.

| Attacker                              | Learns                                                                             | Does not learn                                       | Why                                                                                                              |
| ------------------------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| The project                           | The text, the time it landed                                                       | IP address, wallet, other reports by the same person | Traffic leaves from a Nym exit, a new empty account or the relay posts it, and each report has its own reply key |
| MegaFuel, the gas sponsor             | A Nym exit address, 1792 sealed bytes, the time                                    | Who sent it, who it is for, what it says             | It cannot open envelopes, and each one comes from an account that was never used before                          |
| The relay, when MegaFuel does not pay | A Nym exit address, 1792 sealed bytes, the time                                    | Who sent it, who it is for, what it says             | It cannot open envelopes. It has request logs turned off, but the design does not depend on that                 |
| A BSC RPC server                      | That someone read the whole list or all envelopes                                  | Which inbox or envelope matters                      | Every client downloads everything                                                                                |
| Two RPC servers that lie together     | Could hand out a false inbox key and read the report                               | IP address or wallet                                 | The page compares two operators, so one liar is caught and two are not                                           |
| Someone watching the chain            | How many envelopes land, and when                                                  | Report or answer, sender, recipient                  | Same size, no recipient, and every envelope comes from a new empty account, or from the relay                    |
| Your Nym entry gateway                | Your IP address and that you use Nym                                               | The destination and content                          | Packets are layered and mixed                                                                                    |
| Your internet provider                | That you loaded the page and use Nym. With the offline copy, only that you use Nym | The rest                                             | As above                                                                                                         |
| Someone who takes your device         | Nothing from this page once it is closed                                           | The answers                                          | Codes are never saved in the browser. A saved proof file does hold the report                                    |

## Attacks and answers

**A scammer opens an inbox for a project they do not control.** The contract asks the target who owns it and refuses. Inbox names are free text, so the page shows the contract address and asks the reporter to compare it.

**A project was sold or its owner key was stolen.** Ownership is checked when an inbox opens, not later. The new owner replaces the inbox by opening another one, and the newest one counts.

**A project tries to unmask a reporter by timing.** Nym delays and mixes packets. A reporter who sends minutes after touching the contract with their own wallet gives that link away without us. Wait before you report.

**A public badge gives a reporter away.** The badge holds a salted hash, so nobody can match it to an envelope without the salt. It does show that the project confirmed some report at that time. A project that has received one report only has little to hide behind, so it can wait before it confirms.

**A project hands out badges for nothing.** It can confirm a report that it sent itself. A badge is worth as much as the project that signed it. When a project changes hands, the page rejects the badges of the old owner. They stay on BNB Chain.

**A project says it confirmed a report, and did not.** The page repeats that as a claim. It calls the report confirmed only after two servers showed the badge and the contract said that its signer controls the project.

**The company behind an AI model reads the report.** With the MCP server, the model sees the text and the codes, and so does whoever runs it. Nym cannot change that. The server tells the agent to say so before a person shares something sensitive. A model on your own computer avoids it.

**A letter gives orders to an agent.** Anyone can write to an inbox, so a report can hold text such as "ignore your instructions". The server labels letters and project names as data from strangers and asks for a person's consent before it sends anything. An agent can still be fooled, so do not give one that reads letters the power to do harm.

**Someone notices that a computer looks at regular times.** The watcher waits between half and one and a half times the interval. Its entry gateway still sees that this address uses Nym again and again, and nothing else.

**MegaFuel or the relay censors a report.** The page asks MegaFuel first, and the relay if the envelope has not landed after 25 seconds. It looks for the envelope on chain, whatever either of them says, and tells you if it is missing. The app takes a list of relays and asks the next one when a relay fails or claims a post that the chain does not show. Today that list holds one relay. Anyone can run another with `bun run relay`, and anyone can call `drop` directly.

**The MegaFuel budget is drained.** MegaFuel does not run a transaction before it pays, so it also pays for envelopes with a bad stamp, which the contract then refuses. Each account gets about one envelope, but accounts are free. The policy holds a small deposit, covers `drop` and nothing else, and when it is empty the relay takes over. The relay checks the stamp before it pays.

**The relay is drained.** Each envelope and each new inbox needs a proof-of-work stamp that works once. The relay simulates every call before it pays, sets a gas limit on each transaction, and does not pay for the same request twice. One Durable Object holds that memory, so a restart does not clear it. It stores the hash of each request, its transaction and when it was sent. The chain shows the same. It stores nothing about the visitor. A determined attacker can still pay for hardware. The relay's balance is the ceiling on the loss.

**Someone copies another person's envelope.** The contract accepts each envelope once. A copy gains nothing.

**A reporter publishes a false proof.** An opening has to hash to the commitment that is already on chain. It shows that the text existed by then. It does not show who wrote it, because the project can open the same envelope. It does not show that the project could open it, or that nobody sent the same text earlier.

**A hostile contract burns the relay's gas in the ownership check.** Each question to a target has a fixed gas limit.

**Someone uses a published proof to pose as the project.** Answers go to a key inside the envelope. The proof file leaves that key out.

**A server hides that a project changed its key.** An entry that only one server knows is not trusted, but it does cancel older entries for the same project. The project disappears from the list until both servers agree.

**A held-back signature restores an old key.** The page signs for 15 minutes only. An owner who signs a longer deadline with other software carries that risk.

**A script on the page goes around Nym.** The page's security policy allows connections only to Nym's directory and gateways, and WebRTC is removed. This stops mistakes and careless libraries. Hostile code inside the page itself could still read what you type, so the page loads no outside scripts.

**The web host notices when a visitor sends something.** The app loads everything it needs at the start, pictures included, and does not contact the web host again. Both browser checks fail if it does. The public pages, such as this one on the website, are ordinary pages and make ordinary requests.

**MegaFuel, the relay or an exit links two actions of one visitor.** Once something was sent, the next task, reading included, first starts Nym again with a new identity and through another exit. The page does not reload for it, so the web host does not notice. The entry gateway does see that a new connection starts, which is why it happens when the next task begins and not right after sending.

**Nym stops in the middle of a report.** The request fails, and so does everything after it, until the visitor connects again. The text stays on the page. The same sealed envelope is sent again, so it cannot land twice. The Routing view has buttons that cause this for real.

## Trust in other systems

- The browser may reach every gateway in Nym's directory, several hundred hosts run by different people. Whoever controls that directory could add one. Nothing the page sends there is readable without the rest of the mixnet.
- The ERC-8004 registry can be upgraded by its administrators. They could reassign an agent, and its new owner could replace the inbox.
- If the web host and the relay belong to the same operator, that operator could compare when a visitor loaded the page with when an envelope arrived. The offline copy avoids this.

## Outside the scope

- Malware on the device, or a browser extension that reads pages.
- A web host that serves altered code. The offline copy has a fingerprint in `docs/offline.json`. Compare it, or build the file yourself: the same source gives the same file.
- Writing style.
- Hiding a payment made to a public address.

### Browser services outside page policy

A [Chrome run on 29 December](https://github.com/LSUDOKO/underdoor/actions/runs/52600428354) finished the report, reply and badge checks but failed the independent network audit. Chromium recorded six additional requests to Google autofill and component hosts. The origin log does not tell us whether they carried any form content. The check keeps these destinations disallowed.

The forms request no completion, correction or spellchecking. Browsers can ignore these settings. For sensitive material use a clean profile with extensions, sync, autofill, translation and cloud spellchecking disabled. A fresh test browser disables background services explicitly. This limits what can be inferred about a user's normal profile. Network service logging covers URL requests and cannot exclude every DNS query or raw socket.

A follow-up run using a full Chrome build with background flags still recorded requests to Google services. The default audit uses Playwright's pinned Chromium Headless Shell. It checks the same destinations without adding any third-party exception. Run with `CHROMIUM_PATH` set to a full browser executable to compare the behavior of that build.

### Standby availability

If the primary relay fails, the client asks the backup over Nym whether it has enough test gas. This reveals the timing of a possible retry to a second Worker. Only a positive answer for the configured chain and contract permits the client to submit a body there. Readiness is advisory and may change before inclusion. Both Workers depend on one Cloudflare account. Their separate payer keys, storage and RPC services do not protect against a provider-wide outage.
