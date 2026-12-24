import browserCheck from "../../../docs/browser-check.json" with { type: "json" };

/** The parts of the front page that rest on outside sources, and the film. Each source was opened on 24 December 2026. */
export const problem = `<a href="https://state.disclose.io/">disclose.io lists 75 confirmed legal threats</a> against people who reported security holes in good faith, from 2000 to 2026. In a 2016 survey of 414 researchers, <a href="https://www.ntia.gov/files/ntia/publications/2016_ntia_a_a_vulnerability_disclosure_insights_report.pdf">60 percent named legal action</a> as a reason they might not work with a vendor.`;

const CASES = [
  {
    title: "Malta, 2022: the email went to the police",
    text: "Students emailed a company about holes in its app. The founder passed the email to the police. They were arrested, taken to court in 2025 and then pardoned.",
    source: "Times of Malta",
    href: "https://timesofmalta.com/article/pardon-issued-students-lecturer-ethical-hacking-case.1112315",
  },
  {
    title: "Germany, 2021: searched, then fined €3,000",
    text: "A contractor reported a flaw that exposed the data of almost 700,000 people. The vendor filed a complaint. The last appeal failed in 2025.",
    source: "heise online",
    href: "https://www.heise.de/en/news/Federal-Constitutional-Court-rejects-appeal-in-Modern-Solution-case-10663687.html",
  },
  {
    title: "Crypto, 2017: “He should be scared”",
    text: "University researchers told IOTA about a flaw in its cryptography in private. One founder answered with vague legal threats against one of them.",
    source: "IEEE Spectrum",
    href: "https://spectrum.ieee.org/cryptographers-urge-users-and-researchers-to-abandon-iota-after-leaked-emails",
  },
  {
    title: "Any day: your wallet shows your IP address",
    text: "Sending a message from a wallet gives you away too. The server that takes the transaction receives your IP address together with your wallet address.",
    source: "Consensys, maker of MetaMask",
    href: "https://consensys.com/blog/privacy-policy-update",
  },
];
export const cases = `<ul class="wrap cases">
${CASES.map(({ title, text, source, href }) => `<li><h3>${title}</h3><p>${text}</p><a href="${href}">${source}</a></li>`).join("\n")}
</ul>`;

const seconds = browserCheck.steps.at(-1)?.atSecond ?? 0;
export const tour = `<section class="wrap band tour">
<div class="copy">
<h2>The whole story, on the real thing</h2>
<p>Recorded on this site on ${browserCheck.createdAt.slice(0, 10)}, over the real Nym mixnet and BSC testnet.</p>
</div>
<div class="tour-frame glass"><video src="./media/tour.mp4" poster="./media/tour.webp" width="1280" height="868" controls muted loop playsinline preload="none" aria-label="A practice inbox opens, a report is written, sealed and sent, the project answers, the stranger reads the answer, and nine attempts to go around Nym are refused"></video></div>
<p class="hint">Getting to the answer took ${seconds} seconds. The waits are sped up and marked in the film. A script did the clicking.</p>
</section>`;
