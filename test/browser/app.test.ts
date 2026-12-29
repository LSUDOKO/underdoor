import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { type Browser, chromium, type Page } from "playwright";
import {
  type Abi,
  createPublicClient,
  createTestClient,
  createWalletClient,
  getAddress,
  type Hex,
  http,
  zeroAddress,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { foundry } from "viem/chains";
import { BAS, SCHEMA, SCHEMA_REGISTRY, schemaAbi } from "../../src/core/badge.ts";
import { createClient } from "../../src/core/client.ts";
import { ENVELOPE_SIZE, IDENTITY_REGISTRY } from "../../src/core/door.ts";
import { keysFrom } from "../../src/core/envelope.ts";
import { createRoute, ECHO, SPONSOR } from "../../src/core/route.ts";
import { findStamp } from "../../src/core/stamp.ts";
import { Payer } from "../../src/relay/worker.ts";
import { DOOR, RELAYS } from "./config.local.ts";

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

const owner = privateKeyToAccount(generatePrivateKey());
let vault: Hex;

let chain: ReturnType<typeof Bun.spawn>;
let server: ReturnType<typeof Bun.serve>;
let browser: Browser;
let page: Page;
const outside: string[] = [];
/** The exit each envelope left through, and the one of the last read. */
const exits: number[] = [];
let readThrough = 0;
let dropsFail = false;
/** An exit that lets nothing through any more. */
let silentExit = 0;
/** Requests to the web host itself. After the page has loaded there must be none, or it could tell who is sending. */
const toWebHost: string[] = [];

const artifact = async (path: string): Promise<{ abi: Abi; bytecode: Hex; deployed: Hex }> => {
  const json = await Bun.file(`contracts/out/${path}.json`).json();
  return { abi: json.abi, bytecode: json.bytecode.object, deployed: json.deployedBytecode.object };
};

/** Plays every remote host the page talks to. */
async function proxy(url: string, body: string): Promise<Response> {
  const isDrop =
    url.endsWith("/drop") || (url.startsWith(SPONSOR) && body.includes("eth_sendRawTransaction"));
  if (dropsFail && isDrop) return Response.json({ error: "Unavailable" }, { status: 400 });
  if (url.startsWith(RELAYS[0])) return relay.fetch(new Request(url, { method: "POST", body }));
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
  const chainAdmin = createTestClient({ mode: "anvil", chain: foundry, transport: http(RPC) });
  const { contracts } = await Bun.file("test/fixtures/bas.json").json();
  for (const [address, bytecode] of Object.entries(contracts) as [Hex, Hex][])
    await chainAdmin.setCode({ address, bytecode });
  const hash = await wallet.deployContract({
    abi,
    bytecode,
    args: [IDENTITY_REGISTRY, BigInt(DOOR.stampBits)],
  });
  await reader.waitForTransactionReceipt({ hash });
  await chainAdmin.setCode({
    address: IDENTITY_REGISTRY,
    bytecode: (await artifact("Underdoor.t.sol/Agents")).deployed,
  });

  await wallet.writeContract({
    address: SCHEMA_REGISTRY,
    abi: schemaAbi,
    functionName: "register",
    args: [SCHEMA, zeroAddress, false],
  });

  const project = await artifact("Underdoor.t.sol/OwnedProject");
  const deployed = await wallet.deployContract({ ...project, args: [owner.address] });
  vault = (await reader.waitForTransactionReceipt({ hash: deployed })).contractAddress ?? "0x";

  expect(await Bun.spawn(["bun", "scripts/build.ts", "--local"], { stdout: "ignore" }).exited).toBe(0);
  server = Bun.serve({
    port: 0,
    fetch(request) {
      const { pathname } = new URL(request.url);
      // Cloudflare serves /app from app.html.
      const file = pathname === "/" ? "/index.html" : pathname.includes(".") ? pathname : `${pathname}.html`;
      return new Response(Bun.file(`dist-local${file}`));
    },
  });
  browser = await chromium.launch(
    process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : { channel: "chrome" },
  );
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(15_000);
  page.on("request", (request) => {
    const { origin, pathname } = new URL(request.url());
    if (origin === server.url.origin) toWebHost.push(pathname);
    if (!request.url().startsWith(server.url.href) && !/^(blob|data):/.test(request.url()))
      outside.push(request.url());
  });
  await page.exposeFunction("throughTheTest", async (url: string, body: string, exit: number) => {
    if (body.includes("eth_sendRawTransaction") && body.length > 2 * ENVELOPE_SIZE) exits.push(exit);
    if (exit === silentExit) throw new Error("The exit is silent.");
    if (body.includes("eth_call")) readThrough = exit;
    return (await proxy(url, body)).text();
  });
  // A wallet that signs the JSON it is given and nothing else, like a browser extension.
  await page.exposeFunction("walletSigns", (json: string) => owner.signTypedData(JSON.parse(json)));
  await page.addInitScript((address) => {
    const signs = (window as unknown as { walletSigns: (json: string) => Promise<string> }).walletSigns;
    const request = async ({ method, params }: { method: string; params?: string[] }) =>
      method === "eth_requestAccounts"
        ? [address]
        : method === "eth_signTypedData_v4"
          ? signs(params?.[1] ?? "")
          : null;
    Object.assign(window, { ethereum: { request } });
  }, owner.address);
  await page.goto(`${server.url.href}app`);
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
const shot = async (name: string) => {
  await page.evaluate(() => scrollTo(0, 0));
  await page.waitForTimeout(700); // Entrances take half a second.
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};
const button = (name: string) => page.getByRole("button", { name, exact: true });
const view = () => page.locator("section:not([hidden])");

test("a report goes from a stranger to the project and back", async () => {
  await page.getByText("Connected through Nym").waitFor();
  const loaded = toWebHost.length;
  await tab("Project inbox");
  await shot("inbox");
  // On a phone, what the app is doing shows above the menu while it works.
  await page.setViewportSize({ width: 375, height: 700 });
  await button("Open a practice inbox").click();
  const menu = await page.getByRole("navigation").boundingBox();
  const doing = await view().locator(".hint[role=status]").boundingBox();
  if (!menu || !doing) throw new Error("The menu or the message is missing.");
  expect(doing.y).toBeGreaterThan(0);
  expect(doing.y + doing.height).toBeLessThanOrEqual(menu.y);
  await page.screenshot({ path: `${SHOTS}/phone-working.png` });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByText("Practice project has an inbox.").waitFor();
  await shot("inbox-opened");

  await page.getByRole("link", { name: "Send it a test report" }).click();
  await page.getByRole("combobox").selectOption({ index: 1 });
  await button("Continue to the report").click();
  await page.getByLabel("critical").check();
  await page.getByLabel("What is wrong, in one line").fill("Anyone can drain the vault");
  await page
    .getByLabel("How to reproduce it")
    .fill("withdraw() never checks msg.sender.\nCall it from any account.");
  await shot("report");
  await button("Continue to the check").click();
  await shot("report-check");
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
  // Three envelopes, three exits, none of them the one that opened the inbox, and reading uses yet another.
  expect(new Set([1, ...exits, readThrough]).size).toBe(5);

  // When an exit falls silent, the next try does not use it again.
  silentExit = readThrough;
  await button("Look again").click();
  await view().getByRole("alert").waitFor();
  await button("Look again").click();
  await view().getByRole("alert").waitFor({ state: "detached" });
  await view().getByText("The same bug is in the old vault.").waitFor();
  expect(readThrough).not.toBe(silentExit);

  // The project confirms in public. The reporter finds the badge with the same code and can show it to anyone.
  // The badge gets published, and then the letter about it fails. A second click may not publish a second badge.
  dropsFail = true;
  await button("Confirm: valid and fixed").click();
  await view().getByRole("alert").waitFor();
  dropsFail = false;
  // Here the message has its place above the letters, so on a phone it has to stay at the top of the screen.
  await page.setViewportSize({ width: 375, height: 500 });
  await button("Confirm: valid and fixed").click();
  const telling = await view().locator(".hint[role=status]").boundingBox();
  expect(telling?.y).toBeGreaterThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 900 });
  await button("Confirmed in public").waitFor();
  await shot("inbox-confirmed");
  const badges = await createPublicClient({ chain: foundry, transport: http(RPC) }).getLogs({
    address: BAS,
    fromBlock: 0n,
  });
  expect(badges).toHaveLength(1);
  await tab("Read replies");
  await button("Look again").click();
  await button("Check it on BNB Chain").click();
  await view().getByText("The project confirmed your report: valid and fixed.").waitFor();
  await shot("replies-badge");
  const badgeDownload = page.waitForEvent("download");
  await button("Save badge file").click();
  const badge = JSON.parse(await Bun.file(await (await badgeDownload).path()).text());
  const show = (content: unknown) =>
    page.getByLabel("Proof or badge file").setInputFiles({
      name: "badge.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(content)),
    });
  await tab("Prove a report");
  await show(badge);
  await page.getByText("The project confirmed envelope 0: valid and fixed.").waitFor();
  await shot("proof-badge");
  await show({ ...badge, index: 1 });
  await page.getByText("BNB Chain has no such badge for this report.").waitFor();

  await page.getByLabel("Proof or badge file").setInputFiles(proof);
  await page.getByText(/^The text matches envelope 0/).waitFor();
  await shot("proof");
  const forged = JSON.parse(await Bun.file(proof).text());
  forged.index = 1;
  await page.getByLabel("Proof or badge file").setInputFiles({
    name: "forged.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(forged)),
  });
  await page.getByText("The proof is false.").waitFor();
  await tab("Routing");
  await page.getByRole("heading", { name: "Can this page go around Nym?" }).waitFor();
  // Every view has now been open, pictures included.
  expect(await page.evaluate(() => [...document.images].every((image) => image.naturalWidth > 0))).toBe(true);
  expect(toWebHost.slice(loaded)).toEqual([]);
}, 60_000);

test("the owner of a contract opens its inbox with a browser wallet", async () => {
  await page.reload();
  await page.getByText("Connected through Nym").waitFor();
  await tab("Project inbox");
  await page.getByLabel("Contract address on BSC testnet").fill(vault);
  await page.getByLabel("Project name").fill("Vault");
  // MetaMask fails with a plain object, not with an Error. Its reason must reach the owner.
  await page.evaluate(() => {
    const wallet = (window as unknown as { ethereum: { request: (call: { method: string }) => unknown } })
      .ethereum;
    const { request } = wallet;
    wallet.request = async (call) => {
      if (call.method !== "eth_signTypedData_v4") return request(call);
      wallet.request = request;
      throw { code: 4001, message: "User denied message signature." };
    };
  });
  await button("Sign and open the inbox").click();
  await view().getByText("User denied message signature.").waitFor();
  await view().getByText("This inbox is not open yet").waitFor();
  await button("Sign and open the inbox").click();
  await page.getByText("Vault has an inbox.").waitFor();
}, 60_000);

test("a link from a project's site chooses that project, and the web host does not learn which", async () => {
  const link = await view().locator("pre").first().innerText();
  expect(link).toBe(`https://page.test/app#report/${getAddress(vault)}`);
  expect(await view().locator("pre").last().innerText()).toContain(`Contact: ${link}`);
  const asked: string[] = [];
  const visitor = await browser.newPage();
  visitor.on("request", (request) => asked.push(request.url()));
  await visitor.exposeFunction("throughTheTest", async (url: string, body: string) =>
    (await proxy(url, body)).text(),
  );
  await visitor.goto(`${server.url.href}app${new URL(link).hash}`);
  await visitor.getByText("Check that this is the contract with the problem").waitFor();
  expect(await visitor.getByRole("combobox").inputValue()).toBe(`${getAddress(vault)}/0`);
  expect(asked.filter((url) => url.toLowerCase().includes(vault.slice(2, 12).toLowerCase()))).toEqual([]);
  await visitor.goto(`${server.url.href}app#report/${DOOR.address}`);
  await visitor.reload();
  await visitor.getByText("which has no open inbox").waitFor();
  expect(await visitor.getByRole("combobox").inputValue()).toBe("");
  await visitor.close();
}, 60_000);

/** The same client the page uses, acting for the project from somewhere else. */
const elsewhere = createClient({
  door: DOOR,
  rpc: [RPC],
  route: createRoute({
    relays: RELAYS,
    rpc: [RPC],
    transport: async (url, init) => proxy(url, `${init?.body}`),
  }),
});

test("a report is not sealed with a key the project has just replaced", async () => {
  await tab("Report a hole");
  const projects = page.getByRole("combobox");
  await projects.locator("option", { hasText: "Vault" }).waitFor({ state: "attached" });
  await projects.selectOption({
    label: (await projects.locator("option", { hasText: "Vault" }).innerText()).trim(),
  });
  await button("Continue to the report").click();
  await page.getByLabel("What is wrong, in one line").fill("Written slowly");
  await page.getByLabel("How to reproduce it").fill("Slowly.");
  await button("Continue to the check").click();
  const { publicKey } = await keysFrom(new Uint8Array(32).fill(5));
  const before = (await elsewhere.envelopes()).length;
  await elsewhere.openInbox(owner, { target: vault, agentId: 0n, key: publicKey, name: "Vault" }, (id) =>
    findStamp(DOOR, id),
  );
  await button("Slide it under the door").click();
  await page.getByText("just changed or closed its inbox").waitFor();
  expect(await elsewhere.envelopes()).toHaveLength(before);
}, 60_000);

test("the owner of an existing agent opens its inbox with a browser wallet", async () => {
  const agentId = await elsewhere.registerIdentity(owner, "data:,");
  await page.reload();
  await page.getByText("Connected through Nym").waitFor();
  await tab("Project inbox");
  await page.getByLabel("An ERC-8004 agent").check();
  await page.getByLabel("Agent number on BSC testnet").fill(`${agentId}`);
  await page.getByLabel("Project name").fill("My agent");
  await button("Sign and open the inbox").click();
  await page.getByText("My agent has an inbox.").waitFor();
}, 60_000);

test("when Nym stops in the middle of a report, nothing gets out and the report can be sent again", async () => {
  const before = (await elsewhere.envelopes()).length;
  await tab("Routing");
  await button("Break it when my next message goes out").click();
  await view().getByRole("link", { name: "write a report" }).click();
  const projects = page.getByRole("combobox");
  await projects.locator("option", { hasText: "My agent" }).waitFor({ state: "attached" });
  await projects.selectOption({
    label: (await projects.locator("option", { hasText: "My agent" }).innerText()).trim(),
  });
  await button("Continue to the report").click();
  await page.getByLabel("What is wrong, in one line").fill("Cut in the middle");
  await page.getByLabel("How to reproduce it").fill("Pull the plug.");
  await button("Continue to the check").click();
  const sent = exits.length;
  await button("Slide it under the door").click();
  await view().getByText("Nothing was sent another way.").waitFor();
  await page.getByText("Nym has stopped, so nothing can leave this page.").waitFor();
  await shot("nym-cut");
  expect(exits).toHaveLength(sent);
  expect(await elsewhere.envelopes()).toHaveLength(before);
  expect(outside).toEqual([]);

  await button("Slide it under the door").click();
  await view().getByText("Your report is under the door.").waitFor();
  expect(await elsewhere.envelopes()).toHaveLength(before + 1);

  await tab("Routing");
  await button("Break Nym now").click();
  await view().getByText("Around Nym: 10 of 10 attempts blocked").waitFor();
  await page.getByRole("button", { name: "Connect again" }).click();
  await page.getByText("Connected through Nym").waitFor();
}, 60_000);

test("the page policy blocks every direct request", async () => {
  await tab("Routing");
  await button("Try to leak").click();
  await page.locator("#leaks li").first().waitFor();
  const results = await page.locator("#leaks li").allInnerTexts();
  await shot("routing");
  expect(results).toHaveLength(10);
  expect(results.filter((line) => !line.endsWith("blocked by the page"))).toEqual([]);
  expect(outside).toEqual([]);
}, 30_000);

test("the test page compares both ways, then gives up its direct connections", async () => {
  const visitor = await browser.newPage();
  visitor.setDefaultTimeout(30_000);
  let started = false;
  const late: string[] = [];
  // The internet, for the direct half.
  await visitor.route(/^https:\/\/(bsc-|api\.ipify)/, async (route) => {
    const request = route.request();
    if (started) late.push(request.url());
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    const body = request.url().startsWith(ECHO)
      ? "198.51.100.1"
      : await (await proxy(request.url(), request.postData() ?? "")).text();
    await route.fulfill({ status: 200, headers, body });
  });
  await visitor.exposeFunction("throughTheTest", async (url: string, body: string) => {
    started = true;
    return url.startsWith(ECHO) ? "203.0.113.9" : (await proxy(url, body)).text();
  });
  await visitor.goto(`${server.url.href}test`);
  await visitor.getByRole("button", { name: "Run the test" }).click();
  await visitor.getByText("All three rounds passed the routing checks.").waitFor();
  await visitor.getByText("saw 198.51.100.1. Through Nym, it saw 203.0.113.9.").waitFor();
  await visitor.getByText("10 of 10 attempts to get around Nym were blocked.").waitFor();
  expect(late).toEqual([]);
  const download = visitor.waitForEvent("download");
  await visitor.getByRole("button", { name: "Save the report" }).click();
  const saved = await Bun.file(await (await download).path()).text();
  expect(saved).not.toContain("203.0.113.9");
  expect(JSON.parse(saved).passed).toBe(true);
  expect(saved).not.toContain("198.51.100.1");
  expect(JSON.parse(saved).timings.echo.nym.samples).toBe(3);
  expect(JSON.parse(saved).timings.nonce.nym.samples).toBe(3);
  expect(JSON.parse(saved).timings.nonce.direct.samples).toBe(3);
  await visitor.screenshot({ path: `${SHOTS}/test-page.png`, fullPage: true });
  await visitor.close();
}, 60_000);

test("the offline copy sends a report from disk and asks nobody for anything", async () => {
  const visitor = await browser.newPage();
  visitor.setDefaultTimeout(15_000);
  const asked: string[] = [];
  visitor.on("request", (request) => asked.push(request.url()));
  await visitor.exposeFunction("throughTheTest", async (url: string, body: string) =>
    (await proxy(url, body)).text(),
  );
  const file = pathToFileURL("dist-local/underdoor-offline.html").href;
  await visitor.goto(`${file}#report/${vault}`);
  await visitor.getByText("Check that this is the contract with the problem").waitFor();
  const part = visitor.locator("section:not([hidden])");
  const press = (name: string) => part.getByRole("button", { name, exact: true }).click();
  await press("Continue to the report");
  await visitor.getByLabel("What is wrong, in one line").fill("Written offline");
  await visitor.getByLabel("How to reproduce it").fill("From a file on disk.");
  await press("Continue to the check");
  await press("Slide it under the door");
  await part.getByText("Your report is under the door.").waitFor();
  await visitor.screenshot({ path: `${SHOTS}/offline.png` });
  await visitor.getByRole("navigation").getByRole("link", { name: "Routing" }).click();
  await press("Try to leak");
  await part.locator("#leaks li").first().waitFor();
  const leaks = await part.locator("#leaks li").allInnerTexts();
  expect(leaks.filter((line) => line.endsWith("blocked by the page"))).toHaveLength(10);
  expect(asked.filter((url) => url !== file && !/^(blob|data):/.test(url))).toEqual([]);
  expect(await visitor.locator('a[href^="./"], a[href^="http"]').count()).toBe(0);
  await visitor.close();
}, 60_000);

test("the page fits a phone", async () => {
  await page.setViewportSize({ width: 375, height: 800 });
  for (const name of ["Report a hole", "Project inbox", "Routing"]) {
    await tab(name);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await shot(`phone-${name.split(" ")[0]?.toLowerCase()}`);
  }
}, 30_000);
