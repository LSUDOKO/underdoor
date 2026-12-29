/** The parts of the front page that rest on outside sources, and the film. Each source was opened on 24 December 2026. */
export const problem = `<a href="https://state.disclose.io/">disclose.io lists 75 confirmed legal threats</a> against people who reported security holes in good faith, from 2000 to 2026. In a 2016 survey of 414 researchers, <a href="https://www.ntia.gov/files/ntia/publications/2016_ntia_a_a_vulnerability_disclosure_insights_report.pdf">60 percent named legal action</a> as a reason they might not work with a vendor.`;

const CASES = [
  {
    title: "Malta, 2022: the email went to the police",
    text: "Students emailed a company about holes in its app, and the founder told the police. Four students were arrested. Three students and a lecturer were charged, and pardoned in 2025.",
    source: "Times of Malta",
    href: "https://timesofmalta.com/article/pardon-issued-students-lecturer-ethical-hacking-case.1112315",
  },
  {
    title: "Germany: found a flaw, fined €3,000",
    text: "A contractor found a flaw that exposed the data of almost 700,000 people. The courts ruled that the way it was found, with a password read out of the software, was a crime.",
    source: "heise online",
    href: "https://www.heise.de/en/news/Modern-Solution-Convicted-IT-expert-files-constitutional-complaint-10573836.html",
  },
  {
    title: "Crypto, 2017: a founder threatens lawyers",
    text: "University researchers told IOTA about a flaw in its cryptography in private. The exchange ended with vague legal threats from one founder against one of them. IOTA disputed the flaw.",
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

export const tour = `<section class="wrap band tour" id="film">
<div class="copy">
<h2>From first report to verified fix</h2>
<p>Follow a practice report through Nym and BSC testnet. See the team reply, verify the public badge and watch what happens when Nym disconnects.</p>
</div>
<div class="tour-frame glass"><video src="./media/tour.mp4?v=0e039a7" poster="./media/tour.webp?v=0e039a7" width="1280" height="720" controls playsinline preload="none" aria-label="The film about Underdoor: the problem, a report from start to answer, how it works, and the proof"><track kind="captions" src="./media/tour.vtt?v=0e039a7" srclang="en" label="English"></video></div>
<nav class="chapters" aria-label="Film chapters">
<a href="./media/tour.mp4?v=0e039a7#t=0">0:00 <span>Problem</span></a>
<a href="./media/tour.mp4?v=0e039a7#t=23.33">0:23 <span>Demo</span></a>
<a href="./media/tour.mp4?v=0e039a7#t=63.7">1:04 <span>Reply and badge</span></a>
<a href="./media/tour.mp4?v=0e039a7#t=91.13">1:31 <span>Architecture</span></a>
<a href="./media/tour.mp4?v=0e039a7#t=135.13">2:15 <span>Routing tests</span></a>
<a href="./media/tour.mp4?v=0e039a7#t=166.83">2:47 <span>Agents</span></a>
</nav>
<p class="hint">3 minutes · English narration and captions · Network waits shortened · Private codes hidden</p>
</section>`;
