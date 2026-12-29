/**
 * Plays the whole story in Chrome on the published page, over the real mixnet: open a practice inbox, report, answer,
 * read the answer, confirm the report in public, check the badge. Then asks an echo service for its address and tries to leak. Records every host Chrome contacts.
 *
 *   bun run report:browser [address]
 *
 * Writes docs/browser-check.json and docs/browser-check.png, and a film of the whole run to film/.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { PAGE } from "../src/core/config.ts";
import { gatewayOrigins, NYM_DIRECTORY } from "../src/core/gateways.ts";
import { ECHO, FLOWS } from "../src/core/route.ts";
import { readEcho } from "../src/web/measure.ts";
import { capture, inspectLog, workerControl } from "./network-audit.ts";

/** Another address is for trying a build before it is published. */
const site = process.argv[2] ?? PAGE;
const positiveControl = await workerControl();
const observer = await capture();
const browser = observer.browser;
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

await page.goto(`${site}/app`);
await page.getByText("Connected through Nym").waitFor();
done("connected to Nym");
const toWebHost = () => contacted.get(new URL(site).origin) ?? 0;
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
await button("Confirm: valid and fixed").click();
await button("Confirmed in public").waitFor();
await look();
done("the project published a badge: valid and fixed");

await tab("Read replies");
await view().getByLabel("Return code").fill(code);
await button("Look for replies").click();
await view().getByText("Received, thank you.").waitFor();
await look();
done("the reporter read the answer");
await button("Check it on BNB Chain").click();
await view().getByText("The project confirmed your report: valid and fixed.").waitFor();
await look();
done("the reporter found the badge on BNB Chain");

await tab("Routing");
/** The address an echo service saw, asked by the app. */
const seenAddress = async () => {
  await button("Ask an echo service").click();
  const answer = await view()
    .getByText(/api\.ipify\.org saw/)
    .innerText();
  return /saw (\S+)\. /.exec(answer)?.[1] ?? "";
};
const mixnet = await seenAddress();
done("received an echo through Nym");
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
await view().locator("#leaks li").first().waitFor();
const attempts = await view().locator("#leaks li").allInnerTexts();
await look();

await button("Break Nym now").click();
const broken = view().getByText(/^(Through|Around) Nym: /);
await broken.first().waitFor();
const whileBroken = await broken.allInnerTexts();
await look();
done("broke Nym, and nothing got out");
mkdirSync("docs", { recursive: true });
await page.evaluate(() => scrollTo(0, 0));
const screenshot = await page.screenshot({ fullPage: true });
await page.getByRole("button", { name: "Connect again" }).click();
await page.getByText("Connected through Nym").waitFor();
const afterRestart = await seenAddress();
await look();
done("reconnected and received another echo");
await page.close(); // Finishes the film.
const gateways = await gatewayOrigins();
const network = inspectLog(await observer.finish(), gateways, site);
if (!network.passed || !network.assets)
  throw new Error(`Browser network audit failed: ${JSON.stringify(network)}`);
done("checked Chromium network traffic including workers");

const direct = await readEcho(await fetch(ECHO));
const run = process.env.GITHUB_RUN_ID
  ? `https://github.com/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
  : null;
const result = {
  createdAt: new Date().toISOString(),
  run,
  page: site,
  steps,
  // A GitHub machine is thrown away after the run. Anyone else's address is left out.
  sourceIp: { mixnet, direct: run ? direct : "203.0.113.7", directIsRedacted: !run },
  netLog: { positiveControl, ...network },
  contacted: contactedByApp,
  toWebHostAfterLoading,
  flows: flows.map(([flow, host, sent, failed, median]) => ({ flow, host, sent, failed, median })),
  attempts,
  broken: { whileBroken, afterRestart },
};
const expected = [new URL(site).origin, NYM_DIRECTORY, ...gateways];
const strangers = Object.keys(contactedByApp).filter((origin) => !expected.includes(origin));
if (!mixnet || mixnet === direct) throw new Error("The echo service did not see a different address.");
if (flows.some(([flow, , sent]) => flow !== FLOWS.dropByRelay.label && !Number(sent)))
  throw new Error("A flow was not used.");
if (toWebHostAfterLoading) throw new Error("The page contacted the web host while in use.");
if (strangers.length) throw new Error(`Not the page and not Nym: ${strangers.join(", ")}`);
if (!afterRestart || afterRestart === mixnet || afterRestart === direct)
  throw new Error("Nym did not come back through another exit.");
if (
  whileBroken.length !== 2 ||
  !whileBroken[0]?.includes("Nothing was sent another way") ||
  whileBroken[1] !== `Around Nym: ${attempts.length} of ${attempts.length} attempts blocked`
)
  throw new Error("Something got out while Nym was broken.");
if (!attempts.length || attempts.some((line) => !line.endsWith("blocked by the page")))
  throw new Error("A request leaked.");
writeFileSync("docs/browser-check.png", screenshot);
writeFileSync("docs/browser-check.json", `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify(result, null, 2));

process.exit(0);
