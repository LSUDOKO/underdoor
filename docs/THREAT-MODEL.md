# Threat model

Underdoor protects one thing first: the link between a report and the person who sent it. It protects the content of the report second.

| Attacker                          | Learns                                               | Does not learn                                       | Why                                                                                              |
| --------------------------------- | ---------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| The project                       | The text, the time it landed                         | IP address, wallet, other reports by the same person | Traffic leaves from a Nym exit, the relay posts it, and each report has its own reply key        |
| The relay                         | A Nym exit address, 4096 sealed bytes, the time      | Who sent it, who it is for, what it says             | It cannot open envelopes. It has request logs turned off, but the design does not depend on that |
| A BSC RPC server                  | That someone read the whole list or all envelopes    | Which inbox or envelope matters                      | Every client downloads everything                                                                |
| Two RPC servers that lie together | Could hand out a false inbox key and read the report | IP address or wallet                                 | The page compares two operators, so one liar is caught and two are not                           |
| Someone watching the chain        | How many envelopes land, and when                    | Report or answer, sender, recipient                  | Same size, no recipient, same sender account                                                     |
| Your Nym entry gateway            | Your IP address and that you use Nym                 | The destination and content                          | Packets are layered and mixed                                                                    |
| Your internet provider            | That you loaded the page and use Nym                 | The rest                                             | As above                                                                                         |
| Someone who takes your device     | Nothing from this page once it is closed             | The answers                                          | Codes are never saved in the browser. A saved proof file does hold the report                    |

## Attacks and answers

**A scammer opens an inbox for a project they do not control.** The contract asks the target who owns it and refuses. Inbox names are free text, so the page shows the contract address and asks the reporter to compare it.

**A project was sold or its owner key was stolen.** Ownership is checked when an inbox opens, not later. The new owner replaces the inbox by opening another one, and the newest one counts.

**A project tries to unmask a reporter by timing.** Nym delays and mixes packets. A reporter who sends minutes after touching the contract with their own wallet gives that link away without us. Wait before you report.

**The relay censors a report.** The page looks for the envelope on chain and says so if it is missing. Anyone can call `drop` directly.

**The relay is drained.** Each envelope and each new inbox needs a proof-of-work stamp, and the relay simulates every call before it pays. A determined attacker can still pay for hardware. The relay's balance is the ceiling on the loss.

**Someone copies another person's envelope.** The contract accepts each envelope once. A copy gains nothing.

**A reporter publishes a false proof.** An opening has to hash to the commitment that is already on chain. It shows that the text existed by then. It does not show who wrote it: the project can open the same envelope.

**A hostile contract burns the relay's gas in the ownership check.** Each question to a target has a fixed gas limit.

## Outside the scope

- Malware on the device, or a browser extension that reads pages.
- A web host that serves altered code. Build it yourself and compare, or run a local copy.
- Writing style.
- Hiding a payment made to a public address.
