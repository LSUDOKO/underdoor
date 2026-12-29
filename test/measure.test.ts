import { expect, test } from "bun:test";
import { median, type Result, readEcho, summarize } from "../src/web/measure.ts";

function fixture(): Result {
  const traces = (["directory", "nonce", "envelopes", "echo"] as const).flatMap((flow) =>
    [10, 20, 40].map((ms) => ({ flow, host: "example.org", at: 123456789, ms, outcome: "ok" as const })),
  );
  return {
    direct: { addresses: ["192.0.2.1", "192.0.2.2", "192.0.2.1"], traces },
    nym: { addresses: Array(3).fill("203.0.113.2"), traces: [...traces] },
    attempts: [{ host: "example.org", result: "blocked" }],
    startMs: 1000,
  };
}

test("an early Nym address matching any direct round fails even if the last exit changed", () => {
  const run = fixture();
  expect(summarize(run).passed).toBe(true);
  run.nym.addresses[0] = "192.0.2.2";
  const report = summarize(run);
  expect(report.passed).toBe(false);
  expect(JSON.stringify(report)).not.toMatch(/192\.0|203\.0|123456789/);
});

test("incomplete samples, missing probes and unblocked bypasses cannot pass", () => {
  const run = fixture();
  run.nym.traces.pop();
  expect(summarize(run).passed).toBe(false);
  expect(summarize({ ...fixture(), attempts: [] }).passed).toBe(false);
  expect(summarize({ ...fixture(), attempts: [{ host: "example.org", result: "leaked" }] }).passed).toBe(
    false,
  );
});

test("echo errors and invalid addresses cannot masquerade as exits", async () => {
  for (const value of ["", "html", "010.1.2.3", "256.1.1.1", "1.2.3.4:8888"])
    await expect(readEcho(new Response(value))).rejects.toThrow();
  await expect(readEcho(new Response("192.0.2.2", { status: 403 }))).rejects.toThrow();
  expect(await readEcho(new Response("192.0.2.2\n"))).toBe("192.0.2.2");
});

test("request medians distinguish no successes from zero and average both middle samples", () => {
  expect(median([])).toBeNull();
  expect(median([0])).toBe(0);
  expect(median([100, 30, 20, 1])).toBe(25);
});
