import { expect, test } from "bun:test";
import browser from "../docs/browser-check.json";
import report from "../docs/routing-report.json";
import { DOOR, RELAYS } from "../src/core/config.ts";
import { hostsOf } from "../src/core/connections.ts";
import { FLOWS, type Flow } from "../src/core/route.ts";
import { median } from "../src/web/measure.ts";

test("published routing evidence covers the current deployment and every declared flow", () => {
  expect(report.door).toEqual(DOOR);
  // Earlier evidence predates the standby. Never count it as measured in a historical run.
  expect(report.relays).toContain(RELAYS[0]);
  for (const url of report.relays) expect([...RELAYS] as string[]).toContain(url);
  for (const trace of [...report.traces.direct, ...report.traces.mixnet]) {
    if (FLOWS[trace.flow as Flow]?.to === "relay")
      expect(report.relays.map((url) => new URL(url).host)).toContain(trace.host);
  }
  expect(report.flows.map((row) => row.flow).sort()).toEqual(Object.keys(FLOWS).sort());
  for (const side of ["direct", "mixnet"] as const) {
    const traces = report.traces[side];
    for (const trace of traces) {
      expect(Object.hasOwn(FLOWS, trace.flow)).toBe(true);
      expect(hostsOf(trace.flow as Flow)).toContain(trace.host);
      expect(trace.ms).toBeGreaterThanOrEqual(0);
      expect(["failed", "ok"]).toContain(trace.outcome);
    }
    let compared = 0;
    for (const row of report.flows) {
      const all = traces.filter((t) => t.flow === row.flow);
      const ok = all.filter((t) => t.outcome === "ok").map((t) => t.ms);
      const middle = median(ok);
      expect(row[side].samples).toBe(ok.length);
      expect(row[side].failed).toBe(all.length - ok.length);
      if (middle === null) continue;
      expect(row[side].medianMs).toBe(Math.round(middle));
      expect(row[side].minMs).toBe(Math.min(...ok));
      expect(row[side].maxMs).toBe(Math.max(...ok));
      if (row.direct.samples && row.mixnet.samples && row.flow !== "echo") compared++;
    }
    expect(compared).toBeGreaterThanOrEqual(3);
  }
});

test("published echo observations differ and browser bypass probes were blocked", () => {
  const { mixnet, direct, directIsRedacted } = report.sourceIp;
  expect(directIsRedacted).toBe(false);
  expect(direct.length).toBeGreaterThan(0);
  expect(mixnet.length).toBeGreaterThan(0);
  for (const ip of mixnet) expect(direct).not.toContain(ip);
  expect(browser.sourceIp.directIsRedacted).toBe(false);
  expect(browser.sourceIp.mixnet).not.toBe(browser.sourceIp.direct);
  expect(browser.toWebHostAfterLoading).toBe(0);
  expect(browser.attempts.length).toBeGreaterThan(0);
  for (const attempt of browser.attempts) expect(attempt).toEndWith(": blocked by the page");
  expect(browser.broken.whileBroken).toContain(
    `Around Nym: ${browser.attempts.length} of ${browser.attempts.length} attempts blocked`,
  );
});

test("published offline capture matches the build and includes an independent control", async () => {
  const audit = await Bun.file("docs/network-audit.json").json();
  expect(audit.file).toEqual(await Bun.file("docs/offline.json").json());
  expect(audit.control).toBe(true);
  expect(audit.gateway).toBeGreaterThan(0);
  expect(audit.directory).toBeGreaterThan(0);
  expect(audit.unexpected).toBe(0);
  expect(audit.assets).toBe(0);
  expect(audit.blocked).toBeGreaterThanOrEqual(RELAYS.length);
  expect(audit.passed).toBe(true);
});
