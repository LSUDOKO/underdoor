/**
 * Opens the built page in Chrome with the real mixnet, asks an echo service for its address, tries to leak, and writes
 * docs/browser-check.json and docs/browser-check.png. Run `bun run build` first.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { RELAY } from "../src/core/config.ts";
import { ECHO, RPC_HOSTS, SPONSOR } from "../src/core/route.ts";

const server = Bun.serve({
  port: 0,
  fetch: (request) => {
    const { pathname } = new URL(request.url);
    return new Response(Bun.file(`dist${pathname === "/" ? "/index.html" : pathname}`));
  },
});
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });

const contacted = new Map<string, number>();
const count = (url: string) => {
  const { host, protocol } = new URL(url);
  if (protocol === "blob:" || protocol === "data:" || host === server.url.host) return;
  contacted.set(`${protocol}//${host}`, (contacted.get(`${protocol}//${host}`) ?? 0) + 1);
};
page.on("request", (request) => count(request.url()));
page.on("websocket", (socket) => count(socket.url()));

const started = performance.now();
await page.goto(`${server.url.href}#routing`);
await page.getByText("Connected through Nym").waitFor({ timeout: 120_000 });
const setupMs = Math.round(performance.now() - started);
await page.getByRole("button", { name: "Ask an echo service" }).click();
const answer = await page.getByText(/api\.ipify\.org saw/).innerText({ timeout: 150_000 });
const throughNym = [...contacted.keys()];

await page.getByRole("button", { name: "Try to leak" }).click();
await page.locator(".attempts li").first().waitFor();
const attempts = await page.locator(".attempts li").allInnerTexts();
mkdirSync("docs", { recursive: true });
await page.screenshot({ path: "docs/browser-check.png" });
await browser.close();
await server.stop(true);

const direct = (await (await fetch(ECHO)).text()).trim();
const mixnet = /saw (\S+)\. /.exec(answer)?.[1] ?? "";
const app = [...RPC_HOSTS, RELAY, SPONSOR, ECHO].map((url) => new URL(url).host);
const leaked = throughNym.filter((url) => app.includes(new URL(url).host));
const result = {
  createdAt: new Date().toISOString(),
  setupMs,
  sourceIp: { mixnet, direct: "203.0.113.7", directIsRedacted: true, different: mixnet !== direct },
  contacted: throughNym,
  attempts,
};
writeFileSync("docs/browser-check.json", `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify(result, null, 2));
if (!mixnet || mixnet === direct) throw new Error("The echo service did not see a different address.");
if (leaked.length) throw new Error(`Contacted directly: ${leaked.join(", ")}`);
if (attempts.some((line) => !line.endsWith("blocked by the page policy")))
  throw new Error("A request leaked.");
process.exit(0);
