/**
 * The public pages as plain HTML, written when the site is built. Every number on them comes from the files in
 * docs/ that the live runs wrote, so a page cannot say more than the evidence does.
 */

import benchmark from "../../../docs/benchmark.json" with { type: "json" };
import browserCheck from "../../../docs/browser-check.json" with { type: "json" };
import live from "../../../docs/live-checks.json" with { type: "json" };
import audit from "../../../docs/network-audit.json" with { type: "json" };
import report from "../../../docs/routing-report.json" with { type: "json" };
import { DOOR, PAGE } from "../../core/config.ts";
import { FLOWS } from "../../core/route.ts";

const REPO = "https://github.com/LSUDOKO/underdoor";
const SCAN = "https://testnet.bscscan.com";
const short = (hash: string) => `${hash.slice(0, 6)}…${hash.slice(-4)}`;
const tx = (hash: string) => `<a href="${SCAN}/tx/${hash}">${short(hash)}</a>`;
const seconds = (ms: number | null) => (ms === null ? "Unavailable" : `${(ms / 1000).toFixed(1)} s`);
const total = (pick: (flow: (typeof report.flows)[number]) => number) =>
  report.flows.reduce((sum, flow) => sum + pick(flow), 0);

const throughNym = total((flow) => flow.mixnet.samples + flow.mixnet.failed);
const failed = total((flow) => flow.mixnet.failed);
const blocked = browserCheck.attempts.filter((line) => line.endsWith("blocked by the page")).length;
const label = (flow: string) => FLOWS[flow as keyof typeof FLOWS].label;

const LINKS = [
  ["./#how", "How it works"],
  ["./#sees", "Who sees what"],
  ["./evidence", "Evidence"],
  ["./security", "Security"],
] as const;

function page(options: { title: string; description: string; path: string; body: string }): string {
  const { title, description, path, body } = options;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; media-src 'self' blob:; connect-src 'self'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta name="color-scheme" content="dark">
<meta name="theme-color" content="#060d0c">
<title>${title}</title>
<meta name="description" content="${description}">
<meta property="og:type" content="website">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${PAGE}${path}">
<meta property="og:image" content="${PAGE}/media/card.jpg">
<meta name="twitter:card" content="summary_large_image">
<link rel="canonical" href="${PAGE}${path}">
<link rel="icon" href="./icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="./media/icon-180.png">
<link rel="preload" href="./outfit.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="./base.css">
<link rel="stylesheet" href="./site.css">
<script type="module" src="./site.js"></script>
</head>
<body>
<a class="skip" href="#main">Skip to the content</a>
<header class="nav glass">
<a class="brand" href="./"><img src="./mark.svg" alt="" width="30" height="30">Underdoor</a>
<nav aria-label="Main">
${LINKS.map(([href, name]) => `<a href="${href}"${href === `.${path}` ? ' aria-current="page"' : ""}>${name}</a>`).join("\n")}
<a href="${REPO}">GitHub</a>
</nav>
<button type="button" class="quiet menu" popovertarget="menu">Menu</button>
<a class="button" href="./app">Open app</a>
</header>
<div id="menu" popover>${LINKS.map(([href, name]) => `<a href="${href}">${name}</a>`).join("")}<a href="${REPO}">GitHub</a></div>
<main id="main">
${body}
</main>
<footer>
<div class="wrap foot">
<div>
<a class="brand" href="./"><img src="./mark.svg" alt="" width="30" height="30">Underdoor</a>
<p>Sealed security reports for BNB Chain projects, carried by the Nym mixnet. On BSC testnet. MIT licensed.</p>
</div>
<nav aria-label="Use it"><h2>Use it</h2>
<a href="./app">Report a hole</a><a href="./app#replies">Read replies</a><a href="./app#inbox">Open a project inbox</a><a href="./app#proof">Check a proof</a><a href="./offline">Offline copy</a></nav>
<nav aria-label="Check it"><h2>Check it</h2>
<a href="./test">Test it yourself</a><a href="./evidence">Routing evidence</a><a href="./security">Threat model</a><a href="${SCAN}/address/${DOOR.address}">Contract on BscScan</a><a href="${REPO}">Source code</a></nav>
</div>
<p class="wrap fine">BNB Chain and Nym are trademarks of their owners. Underdoor uses their networks and is not endorsed by either.</p>
</footer>
</body>
</html>
`;
}

const picture = (name: string, alt = "", extra = "") =>
  `<img src="./media/${name}.webp" alt="${alt}" width="900" height="900" loading="lazy"${extra}>`;

/* ------------------------------------------------------------------ landing */

const STEPS = [
  {
    art: "write",
    title: "Write it",
    text: "Pick the contract with the problem and describe the hole. Only its real owner can have an inbox here, because the contract on BNB Chain checks who signs.",
    fact: "No account, no wallet, no BNB",
  },
  {
    art: "same",
    title: "Seal it",
    text: "Your browser locks the report with the project's key and pads it. Reports, answers and thank-you notes all come out the same size, with no recipient on them.",
    fact: "Every envelope is 1,792 bytes",
  },
  {
    art: "mixnet",
    title: "Send it through Nym",
    text: "The envelope crosses five Nym nodes that delay and shuffle traffic. The server at the end sees an exit node's address. If Nym fails, nothing is sent.",
    fact: "There is no direct route to fall back to",
  },
  {
    art: "chain",
    title: "It lands on BNB Chain",
    text: "A brand new account with nothing in it drops the envelope in the contract, and MegaFuel pays the gas. If MegaFuel does not, our relay posts it instead. From then on nobody can delete it, change it or give it another date. That includes us.",
    fact: "The page checks the chain, not our word",
  },
  {
    art: "key",
    title: "Read the answer",
    text: "You keep one code. Come back with it, on any computer, and it opens the project's reply. You can write back and stay a stranger.",
    fact: "The code never leaves the page",
  },
  {
    art: "proof",
    title: "Prove it, if you have to",
    text: "If the project says nobody told it, publish your proof file. Anyone can check that your text was on BNB Chain on that date.",
    fact: "One changed letter and the check fails",
  },
];

const PARTIES = ["The project", "MegaFuel or our relay", "BNB Chain", "Your Nym entry node", "Our web host"];
/** One value per party, in the same order. Empty means it does not learn this. */
const SEES: [string, string[]][] = [
  ["What you wrote", ["Everything you typed", "", "", "", ""]],
  ["Which project it is for", ["That it is for them", "", "", "", ""]],
  ["When it arrived", ["The time it landed", "The time it was sent", "The time it landed", "", ""]],
  ["IP address", ["", "A Nym exit's, not yours", "MegaFuel's or our relay's", "Yours", "Yours"]],
  ["Your wallet", ["", "", "", "", ""]],
  [
    "What else",
    ["", "1,792 sealed bytes", "One more envelope", "That you use Nym", "That you opened the page"],
  ],
];

const STACK = [
  {
    logo: "bnb",
    name: "BNB Smart Chain",
    text: "Holds inbox keys and envelopes. Without it, a relay could drop or reorder reports in secret.",
  },
  {
    logo: "bnb",
    name: "ERC-8004 identities",
    text: "Let the owner of an AI agent open a verified inbox. An agent has no contract owner to ask.",
  },
  {
    logo: "bnb",
    name: "MegaFuel",
    text: "Pays the gas for envelopes, so each one comes from a new, empty account and not from a server of ours. If it does not pay, our relay steps in.",
  },
  {
    logo: "bnb",
    name: "BNB Attestation Service",
    text: "Holds badges that say a report was valid and is fixed, without saying which one. The reporter decides whether to show it.",
  },
  {
    logo: "nym",
    name: "Nym mix-fetch",
    text: `Carries all ${Object.keys(FLOWS).length} kinds of request the app makes. One module sends them, and it has no other way out.`,
  },
];

const MORE = [
  {
    name: "Credit without a name",
    text: "When the hole is fixed, the project can confirm that in public. The badge does not say which report it was. Only you and the project can show that.",
    link: ["./app#proof", "Check a badge"],
  },
  {
    name: "Test it yourself",
    text: "One button asks what servers see of you, tries to get around Nym nine ways, and shows each result.",
    link: ["./test", "Run the test"],
  },
  {
    name: "An offline copy",
    text: "The whole app in one file. Open it from your disk and no web host learns that you use Underdoor.",
    link: ["./offline", "Get the file"],
  },
  {
    name: "For your own site",
    text: "An inbox gives you a report link and a security.txt, the file where researchers look first.",
    link: ["./app#inbox", "Open an inbox"],
  },
  {
    name: "For AI agents",
    text: "An MCP server lets an agent report a hole or answer one. Each call takes a new route through Nym.",
    link: [`${REPO}#let-your-ai-agent-do-it`, "Set it up"],
  },
  {
    name: "Alerts for projects",
    text: "A small program looks into your inbox through Nym and tells you when a letter arrives. The alert stays on your computer.",
    link: [`${REPO}#hear-about-new-letters`, "Set it up"],
  },
];

const FAQ = [
  [
    "Is it free?",
    "Yes. MegaFuel, BNB Chain's gas sponsor, can cover envelope fees on BSC testnet. Otherwise a relay pays if it has enough test gas. You need no wallet to report.",
  ],
  [
    "Why does delivery time vary?",
    `Nym delays and shuffles packets on purpose, and the page waits until the envelope is on BNB Chain. In the routing report, reading envelopes took ${seconds(report.flows.find((flow) => flow.flow === "envelopes")?.mixnet.medianMs ?? null)} through Nym per request. Tunnel startup, retries and chain confirmation can take several minutes.`,
  ],
  [
    "What if I lose my return code?",
    "Then nobody can open the answer, and we cannot help. The code is the key. The page shows it before you send.",
  ],
  [
    "Can the project find out who I am?",
    "Not from Underdoor. It can from what you write, or if you touched the contract with your own wallet a minute earlier. Leave out details only you would know, and wait before you report.",
  ],
  [
    "How do I know the inbox is not a scammer's?",
    "The contract asks the target who owns it and refuses everyone else. Project names are free text, so the page shows you the address to compare.",
  ],
  [
    "Can I use it for a real report today?",
    "Not yet. It runs on BSC testnet, and nobody outside has audited it. The code is open, so you can test every claim on this site before you decide.",
  ],
];

/** Bars on one scale: how long each kind of request takes, through Nym and directly. */
function latency(): string {
  const widest = Math.max(...report.flows.map((flow) => flow.mixnet.medianMs ?? 0));
  // A square root keeps the short direct times visible next to the long ones.
  const bar = (kind: string, name: string, ms: number | null) =>
    ms === null
      ? `<span>${name} unavailable</span>`
      : `<svg class="${kind}" aria-hidden="true"><rect class="bar" width="${(Math.sqrt(ms / widest) * 100).toFixed(1)}%" height="100%" rx="6"/></svg><span><span class="party">${name}: </span>${seconds(ms)}</span>`;
  const rows = report.flows.map(
    ({ flow, mixnet, direct }) =>
      `<li><b>${label(flow)}</b>${bar("nym", "Through Nym", mixnet.medianMs)}${bar("direct", "Directly", direct.medianMs)}</li>`,
  );
  return `<ul class="latency">${rows.join("\n")}</ul>`;
}

const landing = page({
  title: "Underdoor: report a security hole without giving yourself away",
  description:
    "Slide a sealed report under the door of a BNB Chain project. It gets the report. It does not get your name, your wallet or your IP address.",
  path: "/",
  body: `<section class="hero" aria-label="Introduction">
<div class="hero-stage">
<img class="hero-door" src="./media/hero.webp" alt="A dark green door seen from the corridor floor, with warm light coming from the gap under it" width="1672" height="941" fetchpriority="high">
<div class="hero-floor" aria-hidden="true"><img class="hero-note" src="./media/envelope.webp" alt="" width="640" height="386"></div>
<div class="wrap hero-copy">
<h1>Found a hole?<br>Slide it under the door.</h1>
<p class="lead">Report a security hole to a BNB Chain project. It gets the report. It does not get your name, your wallet or your IP address.</p>
<div class="row"><a class="button" href="./app">Report a hole</a><a class="button quiet" href="./app#inbox">Open an inbox for your project</a></div>
</div>
<ul class="hero-foot wrap">
<li><img src="./media/bnb.svg" alt="" width="22" height="22">Built on BNB Chain</li>
<li><img src="./media/nym.svg" alt="" width="24" height="24">Routed through Nym</li>
</ul>
</div>
</section>

<section class="wrap band problem">
<div class="copy">
<h2>Telling them is the risky part</h2>
<p>{{problem}}</p>
<p>A normal message gives you away before anyone has thanked you. An email carries your name. A wallet carries your history. Your connection carries your address.</p>
</div>
${picture("exposed", "A letter with a glowing fingerprint on it, a name tag, and a thread leading back to its sender")}
</section>
{{cases}}

<div id="how"><section class="how">
<div class="wrap how-in">
<div class="how-head"><h2>From your keyboard to their desk, without your name on it</h2></div>
<ol class="how-steps">
${STEPS.map(
  ({ art, title, text, fact }, i) => `<li>
<div class="how-art">${picture(art)}</div>
<div class="how-text"><span class="count">Step ${i + 1} of ${STEPS.length}</span><h3>${title}</h3><p>${text}</p><p class="fact">${fact}</p></div>
</li>`,
).join("\n")}
</ol>
<div class="how-bar" aria-hidden="true"><i></i></div>
</div>
</section></div>

{{tour}}

<section class="wrap band sees" id="sees">
<div class="copy">
<h2>Nobody gets the whole picture</h2>
<p>Your IP address and your report never meet in the same place. Choose someone and see what a report looks like from there.</p>
<div class="parties" role="group" aria-label="Seen by">
${PARTIES.map((name, i) => `<button type="button" class="quiet" data-party="${i}" aria-pressed="${i === 0}">${name}</button>`).join("\n")}
</div>
</div>
<dl class="card" data-party="0" aria-live="polite">
${SEES.map(
  ([field, values]) =>
    `<div><dt>${field}</dt>${values
      .map((value, i) =>
        value
          ? `<dd data-for="${i}"><span class="party">${PARTIES[i]}: </span>${value}</dd>`
          : `<dd data-for="${i}" class="blank"><span class="party">${PARTIES[i]}: </span><span class="bar-text">Does not learn this</span></dd>`,
      )
      .join("")}</div>`,
).join("\n")}
</dl>
</section>

<section class="wrap band proof-band">
<div class="copy wide">
<h2>Do not take our word for it</h2>
<p>A script plays the whole story on BSC testnet, three times through Nym and three times directly, and records every connection. Another one does it in Chrome on this site.</p>
</div>
<ul class="numbers">
<li class="glass"><b data-count="${throughNym}">${throughNym}</b><span>requests through Nym in the ${report.createdAt.slice(0, 10)} report, ${failed || "none"} failed</span></li>
<li class="glass"><b data-count="${blocked}">${blocked}</b><span>of ${browserCheck.attempts.length} attempts to go around Nym refused by the browser</span></li>
<li class="glass"><b>${browserCheck.toWebHostAfterLoading}</b><span>requests to our web host once the app was open</span></li>
<li class="glass"><b>${report.sourceIp.mixnet[0]}</b><span>is what servers saw. The machine's own address was ${report.sourceIp.direct[0]}</span></li>
</ul>
<p><a class="button quiet" href="./evidence">See the evidence</a></p>
</section>

<section class="wrap band">
<div class="copy wide"><h2>More than a form</h2></div>
<ul class="more">
${MORE.map(({ name, text, link: [to, label] }) => `<li class="glass"><h3>${name}</h3><p>${text}</p><a href="${to}">${label}</a></li>`).join("\n")}
</ul>
</section>

<section class="wrap band">
<div class="copy wide"><h2>What it stands on</h2></div>
<ul class="stack">
${STACK.map(
  ({ logo, name, text }) =>
    `<li><img src="./media/${logo}.svg" alt="${logo === "bnb" ? "BNB Chain" : "Nym"}" width="44" height="44" loading="lazy"><h3>${name}</h3><p>${text}</p></li>`,
).join("\n")}
</ul>
</section>

<section class="inside">
<img src="./media/inside.webp" alt="The same door from the inside. A sealed envelope lies on the floor of a warm room" width="1672" height="941" loading="lazy">
<div class="wrap">
<h2>Run a project? Open your side of the door.</h2>
<p>Sign one message as the owner of your contract or ERC-8004 agent. You get an inbox that people can trust and reports you can answer. Underdoor pays the gas.</p>
<div class="row"><a class="button" href="./app#inbox">Open an inbox</a></div>
</div>
</section>

<section class="wrap band faq">
<div class="copy"><h2>Good questions</h2><p>The <a href="./security">threat model</a> answers the harder ones, attacker by attacker.</p></div>
<div>
${FAQ.map(([question, answer]) => `<details><summary>${question}</summary><p>${answer}</p></details>`).join("\n")}
</div>
</section>

<section class="wrap last">
<img src="./icon.svg" alt="" width="132" height="132" loading="lazy">
<h2>The light is on</h2>
<p>Open a practice inbox, send yourself a report and answer it. Allow several minutes. The practice flow uses testnet funds.</p>
<div class="row"><a class="button" href="./app#inbox">Try it with a practice project</a></div>
</section>`,
});

/* ----------------------------------------------------------------- evidence */

const story = report.stories.mixnet[0];
const [first, second, third] = story?.transactions.drops ?? [];
const TOLD = [
  [
    "An empty account registers an ERC-8004 agent. Gas price zero, paid by MegaFuel",
    story?.transactions.register,
  ],
  ["The agent's owner opens an inbox", story?.transactions.openInbox],
  ["A stranger drops a report", first],
  ["The project answers", second],
  ["The stranger writes back", third],
] as const;

const evidence = page({
  title: "Evidence: where every Underdoor request goes",
  description: `${throughNym} requests through Nym, ${failed} failed. ${blocked} of ${browserCheck.attempts.length} attempts to leak refused. Source addresses, sockets, latency and transactions from real runs.`,
  path: "/evidence",
  body: `<section class="wrap title">
<h1>Every request, where it went, and how long it took</h1>
<p class="lead">Start with the latest checks on BSC testnet and Nym. The original measurements below are from ${report.createdAt.slice(0, 10)} and include the raw traces.</p>
<div class="row"><a class="button quiet" href="./data/routing-report.json">Routing report, raw</a><a class="button quiet" href="./data/browser-check.json">Browser check, raw</a><a class="button quiet" href="${report.run}">Log of the run</a></div>
</section>

<section class="wrap band-s" id="release">
<h2>Live checks on ${live.day}</h2>
<div class="pair">
<div class="glass panel"><h3>Hosted browser walkthrough</h3><p class="big">${live.browser.netLog.unexpected} unexpected requests</p><p>Chromium Headless Shell recorded ${live.browser.netLog.assets} website requests, ${live.browser.netLog.directory} directory requests and ${live.browser.netLog.gateway} gateway requests. All ${live.browser.probes.length} bypass probes were blocked. The reporter verified the badge and reconnected after a deliberate Nym shutdown.</p><a href="${REPO}/actions/runs/${live.browser.run}">Review the browser run</a></div>
<div class="glass panel"><h3>Six testnet journeys</h3><p class="big">${live.comparison.sponsorshipFailures} failed sponsorship attempts</p><p>MegaFuel did not sponsor the envelope drops. The relay delivered them. Time to verify the badge was ${live.comparison.nymSeconds.join(", ")} seconds through Nym and ${live.comparison.directSeconds.join(", ")} seconds directly. This comparison predates the standby.</p><a href="${REPO}/actions/runs/${live.comparison.run}">Review the comparison</a></div>
</div>
<p>The standby has a separate payer and RPC. It had no gas at verification time. The browser and agent runs used the primary relay. Both Workers depend on Cloudflare.</p>
<div class="row"><a class="button quiet" href="./data/live-checks.json">Download the results</a><a class="button quiet" href="${REPO}/actions/runs/${live.agent.run}">See the two-agent run</a></div>
</section>

<section class="wrap band-s" id="independent">
<h2>What Chromium saw outside the app</h2>
<p>On ${audit.measuredAt.slice(0, 10)}, a separate Chromium process deliberately sent a worker request to a local server. The network log ${audit.control ? "detected it" : "missed it"}. A fresh browser then ran the offline build over live Nym.</p>
<div class="pair">
<div class="glass panel"><h3>Unexpected requests</h3><p class="big">${audit.unexpected}</p><p>${audit.directory} directory requests, ${audit.gateway} gateway requests and ${audit.assets} web host requests. Chromium blocked ${audit.blocked} bypass probes.</p><a href="./data/network-audit.json">Inspect the capture summary</a></div>
<div class="glass panel"><h3>Direct and Nym timings</h3><p class="big">${benchmark.rounds} rounds per route</p><p>A separate browser run compared three BSC testnet reads plus IP echo. Nym startup took ${seconds(benchmark.startingNymMs)}. The direct phase discloses your IP to the benchmark servers.</p><a href="./data/benchmark.json">Inspect the redacted measurements</a></div>
</div>
<p class="hint">The network log covers browser URL requests, including worker traffic. Chrome can contact separate browser services such as autofill and updates. Use a clean profile with cloud spellcheck and autofill disabled. It cannot prove anonymity or account for operating system DNS. The benchmark ran before the standby relay was added. The older routing data below covers the primary relay.</p>
<div class="row"><a class="button" href="./test">Run the comparison</a></div>
</section>

<section class="wrap band-s">
<h2>Which address servers saw</h2>
<div class="pair">
<div class="glass panel"><h3>Through Nym</h3><p class="big">${report.sourceIp.mixnet.join("<br>")}</p><p class="hint">Exit nodes, chosen at random.</p></div>
<div class="glass panel"><h3>Directly</h3><p class="big">${report.sourceIp.direct.join("<br>")}</p><p class="hint">The machine's own address, shown for contrast. The app never does this.</p></div>
</div>
</section>

<section class="wrap band-s">
<h2>${report.flows.length} kinds of request, all through Nym</h2>
<div class="scroll-x"><table>
<thead><tr><th>Request</th><th>Goes to</th><th>Sent</th><th>Failed</th><th>Median through Nym</th><th>Range</th><th>Median direct</th><th>Median in Chrome, through Nym</th></tr></thead>
<tbody>
${report.flows
  .map(
    ({ flow, hosts, mixnet, direct }) =>
      `<tr><td>${label(flow)}</td><td>${hosts.join("<br>")}</td><td>${mixnet.samples}</td><td>${mixnet.failed}</td><td>${seconds(mixnet.medianMs)}</td><td>${seconds(mixnet.minMs)} to ${seconds(mixnet.maxMs)}</td><td>${seconds(direct.medianMs)}</td><td>${browserCheck.flows.find((row) => row.flow === label(flow))?.median ?? ""}</td></tr>`,
  )
  .join("\n")}
</tbody></table></div>
<p class="hint">The last column is one run in Chrome on this site, on ${browserCheck.createdAt.slice(0, 10)}. Nym is faster on some days and routes than on others, so expect your own times to differ.</p>
</section>

<section class="wrap band-s">
<h2>What privacy costs in seconds</h2>
<p class="legend"><i class="nym"></i>Through Nym <i class="direct"></i>Directly. Medians, on a square-root scale so the short ones stay visible.</p>
${latency()}
<p class="hint">Nym opens a new connection for the first request to a server, so that one is slower. Starting the tunnel took ${report.setupMs.map(seconds).join(", ")} in the three runs.</p>
</section>

<section class="wrap band-s">
<h2>Trying to get out another way</h2>
<div class="pair">
<div class="glass panel"><h3>In the browser</h3><p>The app has a button that attacks itself. On the live site, Chrome refused ${blocked} of ${browserCheck.attempts.length}:</p>
<ul class="attempts">${browserCheck.attempts.map((line) => `<li>${line.replace(": blocked by the page", "")}</li>`).join("")}</ul></div>
<div class="glass panel"><h3>In Node</h3><p>The report script lists every TCP and UDP socket the process opens.</p>
<dl><dt>While the tunnel starts</dt><dd>${Object.keys(report.sockets.setup).join("<br>")}</dd><dt>While the app runs through Nym</dt><dd>${Object.keys(report.sockets.app).join("<br>") || "None"}</dd><dt>UDP sockets</dt><dd>${report.udpSockets || "None"}</dd></dl></div>
</div>
<p class="hint">Three connections cannot use Nym: loading the page, Nym's own directory, and the entry node that carries the packets in. The entry node sees your address and not where the packets go. A project owner's wallet extension also uses its own connection.</p>
</section>

<section class="wrap band-s">
<h2>One whole story on BSC testnet</h2>
<p>It took ${story?.seconds} seconds through Nym. The report, the answer and the reply have the same size and shape, and nothing in them says which one is the report. The first two messages try MegaFuel and can fall back to a relay. The third uses a relay on purpose, to test the way out when MegaFuel does not pay.</p>
<div class="scroll-x"><table><thead><tr><th>Step</th><th>Transaction</th></tr></thead><tbody>
${TOLD.map(([step, hash]) => `<tr><td>${step}</td><td>${hash ? tx(hash) : ""}</td></tr>`).join("\n")}
<tr><td>The project confirms the report in public: valid and fixed</td><td><a href="https://www.testnet.bascan.io/attestation/${story?.badge}">The badge on BNB Attestation Service</a></td></tr>
</tbody></table></div>
<p class="hint">Contract <a href="${SCAN}/address/${DOOR.address}">${DOOR.address}</a>, <a href="https://repo.sourcify.dev/${DOOR.chainId}/${DOOR.address}">source verified on Sourcify</a>.</p>
</section>

<section class="wrap last">
<h2>Run it yourself</h2>
<p><code>bun run report</code> repeats the report. <code>bun run report:browser</code> plays the story in Chrome. In the app, the <a href="./app#routing">Routing tab</a> counts your own requests as you make them.</p>
<div class="row"><a class="button" href="./app#routing">Test it in the app</a><a class="button quiet" href="${REPO}">Read the code</a></div>
</section>`,
});

/* --------------------------------------------------------- security and 404 */

const missing = page({
  title: "Nothing behind this door",
  description: "This page does not exist.",
  path: "/404",
  body: `<section class="wrap last title"><h1>Nothing behind this door</h1><p>This page does not exist. The front door does.</p><div class="row"><a class="button" href="./">Go to the front page</a></div></section>`,
});

async function security(): Promise<string> {
  const text = await Bun.file("docs/THREAT-MODEL.md").text();
  const html = Bun.markdown
    .html(text.replace(/^# .*\n/, ""))
    .replaceAll("<table>", '<div class="scroll-x"><table>')
    .replaceAll("</table>", "</table></div>");
  return page({
    title: "Security: who could learn what about you",
    description: "The threat model of Underdoor, attacker by attacker, with what it does not protect.",
    path: "/security",
    body: `<section class="wrap title"><h1>Who could learn what, and what we cannot protect</h1></section><section class="wrap prose">${html}</section>`,
  });
}

/** File name without its ending, and the page. */
export const OFFLINE_FILE = "underdoor-offline.html";

export const offlinePage = (print: { bytes: number; sha256: string }) =>
  page({
    path: "/offline",
    title: "Offline copy of Underdoor",
    description: "The whole app in one file. Open it from your disk and no web host learns that you use it.",
    body: `<section class="wrap title">
<h1>Keep your own copy</h1>
<p class="lead">Opening our page tells our web host your IP address, and that you came. A copy on your disk never asks us for anything.</p>
</section>
<section class="wrap band-s">
<div class="pair">
<div class="glass panel"><h2>1. Download it</h2>
<p>One file of ${(print.bytes / 1_000_000).toFixed(0)} MB, with Nym inside. Then open it from your disk.</p>
<p><a class="button" href="./${OFFLINE_FILE}" download="${OFFLINE_FILE}">Download the file</a></p>
<p class="hint">This one download still shows us your address, like any other. If that matters, use Tor Browser for it, or get the file from someone else. The fingerprint tells you that it is the right one.</p></div>
<div class="glass panel"><h2>2. Check the fingerprint</h2>
<p>SHA-256 of the file:</p>
<p><code class="fingerprint">${print.sha256}</code></p>
<dl><dt>Linux</dt><dd><code>sha256sum ${OFFLINE_FILE}</code></dd><dt>macOS</dt><dd><code>shasum -a 256 ${OFFLINE_FILE}</code></dd><dt>Windows</dt><dd><code>certutil -hashfile ${OFFLINE_FILE} SHA256</code></dd></dl>
<p class="hint">Compare it with <a href="${REPO}/blob/main/docs/offline.json">the one in the source code</a>, so that you do not have to believe this page. Building the code yourself gives the same file.</p></div>
</div>
</section>
<section class="wrap band-s prose">
<h2>What it changes, and what it does not</h2>
<ul>
<li>It never contacts our web host. The browser refuses every connection except Nym's directory and gateways.</li>
<li>Your provider can still see that you use Nym.</li>
<li>It does not update itself. A new version has a new fingerprint.</li>
</ul>
</section>`,
  });

export async function pages(): Promise<Record<string, string>> {
  const { problem, cases, tour } = await import("./story.ts");
  const index = landing.replace("{{problem}}", problem).replace("{{cases}}", cases).replace("{{tour}}", tour);
  return { index, evidence, security: await security(), 404: missing };
}
