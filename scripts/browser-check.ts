/**
 * Plays the whole story in Chrome on the published page, over the real mixnet: open a practice inbox, report, answer,
 * read the answer. Then asks an echo service for its address and tries to leak. Records every host Chrome contacts.
 *
 *   bun run report:browser
 *
 * Writes docs/browser-check.json and docs/browser-check.png, and a film of the whole run to film/.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { PAGE } from "../src/core/config.ts";
import { gatewayOrigins, NYM_DIRECTORY } from "../src/core/gateways.ts";
import { ECHO, FLOWS } from "../src/core/route.ts";

const browser = await chromium.launch({ channel: "chrome" });
const size = { width: 1280, height: 800 };
const page = await browser.newPage({ viewport: size, recordVideo: { dir: "film", size } });
page.setDefaultTimeout(240_000);

const contacted = new Map<string, number>();
const count = (url: string) => {
  const { origin, protocol } = new URL(url);
  if (protocol !== "blob:" && protocol !== "data:") contacted.set(origin, (contacted.get(origin) ?? 0) + 1);
};
page.on("request", (request) => count(request.url()));
page.on("websocket", (socket) => count(socket.url()));

const started = performance.now();
const steps: { step: string; atSecond: number }[] = [];
const done = (step: string) => {
  const atSecond = Math.round((performance.now() - started) / 1000);
  steps.push({ step, atSecond });
  console.log(`${atSecond} s  ${step}`);
};
/** Leaves a result on screen long enough to be read in the film. */
const look = () => page.waitForTimeout(2500);
const type = (label: string, text: string) => view().getByLabel(label).pressSequentially(text, { delay: 30 });
const view = () => page.locator("section:not([hidden])");
const button = (name: string) => view().getByRole("button", { name, exact: true });
const tab = async (name: string) => {
  const link = page.getByRole("navigation").getByRole("link", { name });
  await link.click();
  await link.and(page.locator("[aria-current=page]")).waitFor();
};

await page.goto(`${PAGE}/app`);
await page.getByText("Connected through Nym").waitFor();
done("connected to Nym");
const toWebHost = () => contacted.get(PAGE) ?? 0;
const toLoad = toWebHost();

await tab("Project inbox");
await button("Open a practice inbox").click();
await view().getByText("Practice project has an inbox.").waitFor();
await look();
done("registered an ERC-8004 agent and opened its inbox");
await view().getByRole("link", { name: "Send it a test report" }).click();
const projects = view().getByRole("combobox");
await projects.locator("option:not([disabled])").last().waitFor({ state: "attached" });
await projects.selectOption({ index: (await projects.locator("option").count()) - 1 });
await button("Continue to the report").click();
await type("What is wrong, in one line", "Practice report: anyone can withdraw");
await type("How to reproduce it", "withdraw() never checks who calls it. Sent by scripts/browser-check.ts.");
await button("Continue to the check").click();
await look();
await button("Slide it under the door").click();
await view().getByText("Your report is under the door.").waitFor();
const code = await view().locator("output").innerText();
await look();
done("dropped a report");

await tab("Project inbox");
await button("Read the inbox").click();
await view().getByRole("heading", { name: "Practice report: anyone can withdraw" }).waitFor();
await look();
await type("Answer the reporter", "Received, thank you.");
await button("Send").click();
await view().getByText("You, just now").waitFor();
await look();
done("the project read it and answered");

await tab("Read replies");
await view().getByLabel("Return code").fill(code);
await button("Look for replies").click();
await view().getByText("Received, thank you.").waitFor();
await look();
done("the reporter read the answer");

await tab("Routing");
await button("Ask an echo service").click();
const answer = await view()
  .getByText(/api\.ipify\.org saw/)
  .innerText();
/** The page's own table: every flow, where it went and how it did. */
const flows = await view()
  .locator("table")
  .first()
  .locator("tbody tr")
  .evaluateAll((rows) =>
    rows.map((row) => [...row.querySelectorAll("th, td")].map((cell) => cell.textContent?.trim() ?? "")),
  );
const contactedByApp = Object.fromEntries(contacted);
const toWebHostAfterLoading = toWebHost() - toLoad;

await button("Try to leak").click();
await view().locator(".attempts li").first().waitFor();
const attempts = await view().locator(".attempts li").allInnerTexts();
mkdirSync("docs", { recursive: true });
await look();
await page.evaluate(() => scrollTo(0, 0));
await page.screenshot({ path: "docs/browser-check.png", fullPage: true });
await page.close(); // Finishes the film.
await browser.close();

const direct = (await (await fetch(ECHO)).text()).trim();
const mixnet = /saw (\S+)\. /.exec(answer)?.[1] ?? "";
const run = process.env.GITHUB_RUN_ID
  ? `https://github.com/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
  : null;
const result = {
  createdAt: new Date().toISOString(),
  run,
  page: PAGE,
  steps,
  // A GitHub machine is thrown away after the run. Anyone else's address is left out.
  sourceIp: { mixnet, direct: run ? direct : "203.0.113.7", directIsRedacted: !run },
  contacted: contactedByApp,
  toWebHostAfterLoading,
  flows: flows.map(([flow, host, sent, failed, median]) => ({ flow, host, sent, failed, median })),
  attempts,
};
writeFileSync("docs/browser-check.json", `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify(result, null, 2));

const expected = [PAGE, NYM_DIRECTORY, ...(await gatewayOrigins())];
const strangers = Object.keys(contactedByApp).filter((origin) => !expected.includes(origin));
if (!mixnet || mixnet === direct) throw new Error("The echo service did not see a different address.");
if (flows.some(([flow, , sent]) => flow !== FLOWS.dropByRelay.label && !Number(sent)))
  throw new Error("A flow was not used.");
if (toWebHostAfterLoading) throw new Error("The page contacted the web host while in use.");
if (strangers.length) throw new Error(`Not the page and not Nym: ${strangers.join(", ")}`);
if (attempts.some((line) => !line.endsWith("blocked by the page"))) throw new Error("A request leaked.");
process.exit(0);
