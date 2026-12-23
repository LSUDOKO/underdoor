import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { type Browser, chromium, type Page } from "playwright";
import { type Abi, createPublicClient, createTestClient, createWalletClient, type Hex, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { foundry } from "viem/chains";
import { IDENTITY_REGISTRY } from "../../src/core/door.ts";
import { SPONSOR } from "../../src/core/route.ts";
import { Payer } from "../../src/relay/worker.ts";
import { DOOR, RELAY } from "./config.local.ts";

/** Drives the built page in Chromium: open an inbox, report, answer, read the answer, prove it. */
const RPC = "http://127.0.0.1:8598";
const SHOTS = "test/browser/shots";
const env = {
  RELAY_KEY: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  DOOR: DOOR.address,
  STAMP_BITS: `${DOOR.stampBits}`,
  RPC_URL: RPC,
  CHAIN_ID: `${DOOR.chainId}`,
} as const;
const kept = new Map<string, unknown>();
const relay = new Payer(
  { storage: { kv: { get: (key) => kept.get(key), put: (key, value) => void kept.set(key, value) } } },
  env,
);

let chain: ReturnType<typeof Bun.spawn>;
let server: ReturnType<typeof Bun.serve>;
let browser: Browser;
let page: Page;
const outside: string[] = [];
/** Requests to the web host itself. After the page has loaded there must be none, or it could tell who is sending. */
const toWebHost: string[] = [];

const artifact = async (path: string): Promise<{ abi: Abi; bytecode: Hex; deployed: Hex }> => {
  const json = await Bun.file(`contracts/out/${path}.json`).json();
  return { abi: json.abi, bytecode: json.bytecode.object, deployed: json.deployedBytecode.object };
};

/** Plays every remote host the page talks to. */
async function proxy(request: Request): Promise<Response> {
  const url = new URL(request.url).searchParams.get("url") ?? "";
  const body = await request.text();
  if (url.startsWith(RELAY)) return relay.fetch(new Request(url, { method: "POST", body }));
  if (url.startsWith(SPONSOR) && body.includes("pm_isSponsorable")) {
    return Response.json({ jsonrpc: "2.0", id: 1, result: { sponsorable: true } });
  }
  return fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body });
}

beforeAll(async () => {
  mkdirSync(SHOTS, { recursive: true });
  chain = Bun.spawn(["anvil", "--port", "8598", "--silent", "--gas-price", "0", "--base-fee", "0"]);
  const reader = createPublicClient({ chain: foundry, transport: http(RPC), pollingInterval: 50 });
  for (let i = 0; i < 50 && !(await reader.getChainId().catch(() => 0)); i++) await Bun.sleep(100);

  const { abi, bytecode } = await artifact("Underdoor.sol/Underdoor");
  const wallet = createWalletClient({
    account: privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"),
    chain: foundry,
    transport: http(RPC),
  });
  const hash = await wallet.deployContract({
    abi,
    bytecode,
    args: [IDENTITY_REGISTRY, BigInt(DOOR.stampBits)],
  });
  await reader.waitForTransactionReceipt({ hash });
  await createTestClient({ mode: "anvil", chain: foundry, transport: http(RPC) }).setCode({
    address: IDENTITY_REGISTRY,
    bytecode: (await artifact("Underdoor.t.sol/Agents")).deployed,
  });

  expect(await Bun.spawn(["bun", "scripts/build.ts", "--local"], { stdout: "ignore" }).exited).toBe(0);
  server = Bun.serve({
    port: 0,
    fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === "/proxy") return proxy(request);
      return new Response(Bun.file(`dist-local${pathname === "/" ? "/index.html" : pathname}`));
    },
  });
  browser = await chromium.launch({ channel: "chrome" });
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(15_000);
  page.on("request", (request) => {
    const { origin, pathname } = new URL(request.url());
    if (origin === server.url.origin && pathname !== "/proxy") toWebHost.push(pathname);
    if (!request.url().startsWith(server.url.href) && !/^(blob|data):/.test(request.url()))
      outside.push(request.url());
  });
  await page.goto(server.url.href);
}, 40_000);

afterAll(async () => {
  await browser?.close();
  await server?.stop(true);
  chain?.kill();
});

const tab = async (name: string) => {
  const link = page.getByRole("navigation").getByRole("link", { name });
  await link.click();
  await link.and(page.locator("[aria-current=page]")).waitFor();
};
const shot = (name: string) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
const button = (name: string) => page.getByRole("button", { name, exact: true });
const view = () => page.locator("section:not([hidden])");

test("a report goes from a stranger to the project and back", async () => {
  await page.getByText("Connected through Nym").waitFor();
  const loaded = toWebHost.length;
  await tab("Project inbox");
  await shot("inbox");
  await button("Open a practice inbox").click();
  await page.getByText("Practice project has an inbox.").waitFor();
  await shot("inbox-opened");

  await page.getByRole("link", { name: "Send it a test report" }).click();
  await page.getByRole("combobox").selectOption({ index: 1 });
  await page.getByLabel("critical").check();
  await page.getByLabel("What is wrong, in one line").fill("Anyone can drain the vault");
  await page
    .getByLabel("How to reproduce it")
    .fill("withdraw() never checks msg.sender.\nCall it from any account.");
  await shot("report");
  await button("Slide it under the door").click();
  await page.getByText("Your report is under the door.").waitFor();
  const code = await view().locator("output").innerText();
  await shot("report-sent");
  const download = page.waitForEvent("download");
  await button("Save proof file").click();
  const proof = await (await download).path();

  await tab("Project inbox");
  await button("Read the inbox").click();
  await page.getByRole("heading", { name: "Anyone can drain the vault" }).waitFor();
  await page.getByLabel("Answer the reporter").fill("Confirmed. We paused the vault.");
  await button("Send").click();
  await page.getByText("You, just now").waitFor();
  await shot("inbox-reading");

  await tab("Read replies");
  await page.getByLabel("Return code").fill(code.toLowerCase());
  await button("Look for replies").click();
  await view().getByText("Confirmed. We paused the vault.").waitFor();
  await page.getByLabel("Write back").fill("Thanks. The same bug is in the old vault.");
  await button("Send").click();
  await view().locator(".mine").waitFor();
  await shot("replies");

  await tab("Project inbox");
  await button("Look again").click();
  await view().getByText("The same bug is in the old vault.").waitFor();

  await tab("Prove a report");
  await page.getByLabel("Proof file").setInputFiles(proof);
  await page.getByText(/^The text matches envelope 0/).waitFor();
  await shot("proof");
  const forged = JSON.parse(await Bun.file(proof).text());
  forged.index = 1;
  await page.getByLabel("Proof file").setInputFiles({
    name: "forged.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(forged)),
  });
  await page.getByText("The proof is false.").waitFor();
  expect(toWebHost.slice(loaded)).toEqual([]);
}, 60_000);

test("the page policy blocks every direct request", async () => {
  await tab("Routing");
  await button("Try to leak").click();
  await page.locator(".attempts li").first().waitFor();
  const results = await page.locator(".attempts li").allInnerTexts();
  await shot("routing");
  expect(results).toHaveLength(7);
  expect(results.filter((line) => !line.endsWith("blocked by the page policy"))).toEqual([]);
  expect(outside).toEqual([]);
}, 30_000);

test("the page fits a phone", async () => {
  await page.setViewportSize({ width: 375, height: 800 });
  for (const name of ["Report a hole", "Project inbox", "Routing"]) {
    await tab(name);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await shot(`phone-${name.split(" ")[0]?.toLowerCase()}`);
  }
}, 30_000);
