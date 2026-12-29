import { expect, test } from "bun:test";
import { inspectLog } from "../scripts/network-audit.ts";
import { NYM_DIRECTORY } from "../src/core/gateways.ts";
import { RPC_HOSTS } from "../src/core/route.ts";

const entry = "wss://gateway.example:9001";
const site = "https://app.example";
const log = (...urls: string[]) => ({
  constants: { logEventTypes: { URL_REQUEST_START_JOB: 42 } },
  events: urls.flatMap((url) => [
    { type: 42, phase: 1, params: { url } },
    { type: 42, phase: 2 },
  ]),
});

test("browser audit requires both directory and gateway and strips paths", () => {
  const ok = inspectLog(log(site, NYM_DIRECTORY, `${entry}/?secret=never`), [entry], site);
  expect(ok.passed).toBe(true);
  expect(JSON.stringify(ok)).not.toContain("secret");
  expect(inspectLog(log(site, NYM_DIRECTORY), [entry], site).passed).toBe(false);
  expect(inspectLog(log(entry), [entry]).passed).toBe(false);
  expect(inspectLog(log(entry, NYM_DIRECTORY, site), [entry]).passed).toBe(false);
});
test("direct RPC, redirects and lookalike gateway origins invalidate the capture", () => {
  for (const url of [
    ...RPC_HOSTS,
    "wss://gateway.example:9002",
    "https://validator.nymtech.net.example",
    "https://app.example.other",
  ]) {
    const result = inspectLog(log(site, NYM_DIRECTORY, entry, url), [entry], site);
    expect(result.unexpected).toBe(1);
    expect(result.passed).toBe(false);
  }
});
test("unsupported or incomplete network captures are rejected", () => {
  expect(() => inspectLog({ constants: { logEventTypes: {} }, events: [] }, [])).toThrow();
  expect(() => inspectLog(log("invalid"), [])).toThrow();
});
