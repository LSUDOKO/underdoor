import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gatewayOrigins } from "../src/core/gateways.ts";
import { capture, inspectLog, workerControl } from "./network-audit.ts";

const control = await workerControl();
console.log("Chromium detected the separate worker's direct request.");
if (process.argv.includes("--control")) process.exit(0);
const gateways = await gatewayOrigins();
const run = await capture();
try {
  const page = await run.browser.newPage();
  page.setDefaultTimeout(120000);
  await page.goto(`${pathToFileURL(resolve("dist/underdoor-offline.html")).href}#routing`);
  await page.getByText("Connected through Nym").waitFor();
  await page.getByRole("button", { name: "Ask an echo service" }).click();
  await page.getByText(/api\.ipify\.org saw/).waitFor();
  await page.getByRole("button", { name: "Try to leak" }).click();
  await page.locator("#leaks li").first().waitFor();
  const attempts = await page.locator("#leaks li").allTextContents();
  if (attempts.some((line) => !line.endsWith("blocked by the page"))) throw new Error("Bypass detected");
  const result = inspectLog(await run.finish(), gateways);
  console.log(JSON.stringify({ control, blocked: attempts.length, ...result }));
  if (!result.passed) throw new Error("Unexpected or missing network traffic");
} finally {
  await run.browser.close();
}
