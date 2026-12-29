import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { NYM_DIRECTORY } from "../src/core/gateways.ts";

// Chromium's network service sees worker requests and redirects even if page instrumentation misses them.
export type NetLog = {
  constants: { logEventTypes: Record<string, number> };
  events: Array<{ type: number; phase: number; params?: { url?: string } }>;
};

export function inspectLog(log: NetLog, gateways: string[], site?: string) {
  const start = log.constants.logEventTypes.URL_REQUEST_START_JOB;
  if (typeof start !== "number") throw new Error("Unsupported Chromium NetLog format");
  const allowed = new Set(gateways.map((url) => new URL(url).origin));
  let directory = 0,
    gateway = 0,
    assets = 0,
    unexpected = 0;
  const origins = new Set<string>();
  for (const event of log.events) {
    if (event.type !== start || event.phase === 2) continue;
    const raw = event.params?.url;
    if (!raw || !URL.canParse(raw)) throw new Error("Incomplete NetLog event");
    const { origin, protocol } = new URL(raw);
    if (["file:", "data:", "blob:", "chrome:", "about:"].includes(protocol)) continue;
    origins.add(origin);
    if (origin === NYM_DIRECTORY) directory++;
    else if (protocol === "wss:" && allowed.has(origin)) gateway++;
    else if (site && origin === new URL(site).origin) assets++;
    else unexpected++;
  }
  return {
    directory,
    gateway,
    assets,
    unexpected,
    origins: [...origins].sort(),
    passed: directory > 0 && gateway > 0 && unexpected === 0,
  };
}

export async function capture() {
  const dir = mkdtempSync(join(tmpdir(), "underdoor-net-"));
  const path = join(dir, "net.json");
  const cleanup = () => rmSync(dir, { recursive: true, force: true });
  process.once("exit", cleanup);
  const browser = await chromium.launch({
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : { channel: "chrome" }),
    // Background Chrome services are outside page CSP and can contact unrelated hosts.
    // Keep the destination check strict even with background services disabled.
    args: [
      `--log-net-log=${path}`,
      "--disable-component-update",
      "--disable-background-networking",
      "--disable-sync",
      "--disable-domain-reliability",
      "--disable-features=AutofillServerCommunication,OptimizationHints,MediaRouter,Translate,CertificateTransparencyComponentUpdater,OnDeviceModel,PasswordManagerOnboarding,AutofillEnableAccountWalletStorage",
    ],
  });
  return {
    browser,
    async finish(): Promise<NetLog> {
      try {
        await browser.close();
        return JSON.parse(readFileSync(path, "utf8"));
      } finally {
        cleanup();
        process.off("exit", cleanup);
      }
    },
  };
}

// Separate process, no third-party requests. Require the detector to notice a deliberately direct worker fetch.
export async function workerControl() {
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => new Response("ok", { headers: { "access-control-allow-origin": "*" } }),
  });
  const run = await capture();
  try {
    const page = await run.browser.newPage();
    await page.evaluate(async (url) => {
      const js = "onmessage=async e=>postMessage(await (await fetch(e.data)).text())";
      const worker = new Worker(URL.createObjectURL(new Blob([js], { type: "text/javascript" })));
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("Control timed out")), 5000);
        worker.onmessage = (e) => {
          clearTimeout(timer);
          worker.terminate();
          if (e.data === "ok") resolve();
          else reject(new Error("Invalid response"));
        };
        worker.postMessage(url);
      });
    }, server.url.href);
    const result = inspectLog(await run.finish(), []);
    if (!result.unexpected || !result.origins.includes(server.url.origin))
      throw new Error("Worker control missing from NetLog");
    return true;
  } finally {
    server.stop(true);
    await run.browser.close();
  }
}
