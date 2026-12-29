import type { Trace } from "../core/route.ts";
import type { Attempt } from "./leak.ts";

export const ROUNDS = 3;
export const TIMED = {
  directory: "Read all inboxes",
  nonce: "Read a public signing nonce",
  envelopes: "Read all envelopes",
  echo: "Ask the echo service",
};

export type Side = { addresses: string[]; traces: Trace[] };
export type Result = { direct: Side; startMs: number; nym: Side; attempts: Attempt[] };

// api.ipify.org is IPv4-only. Never treat an HTTP error or unexpected text as a new exit.
export async function readEcho(response: Response) {
  const value = (await response.text()).trim();
  if (
    !response.ok ||
    !/^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/.test(value) ||
    value.split(".").some((part) => Number(part) > 255)
  )
    throw new Error("The echo service did not return an IPv4 address.");
  return value;
}

export function median(values: number[]) {
  const sorted = values.toSorted((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  const upper = sorted[mid] ?? 0;
  return sorted.length % 2 ? upper : ((sorted[mid - 1] ?? 0) + upper) / 2;
}

function timing(traces: Trace[], flow: string) {
  const mine = traces.filter((t) => t.flow === flow);
  const ok = mine.filter((t) => t.outcome === "ok").map((t) => t.ms);
  return {
    samples: ok.length,
    failed: mine.length - ok.length,
    medianMs: median(ok),
    slowestMs: ok.length ? Math.max(...ok) : null,
  };
}

export function summarize({ direct, nym, attempts, startMs }: Result) {
  const timings = Object.fromEntries(
    Object.keys(TIMED).map((flow) => [
      flow,
      { direct: timing(direct.traces, flow), nym: timing(nym.traces, flow) },
    ]),
  );
  const hidden =
    direct.addresses.length === ROUNDS &&
    nym.addresses.length === ROUNDS &&
    nym.addresses.every((ip) => !direct.addresses.includes(ip));
  const blocked = attempts.filter((a) => a.result === "blocked").length;
  const complete = Object.values(timings).every(
    (pair) => pair.direct.samples >= ROUNDS && pair.nym.samples >= ROUNDS,
  );
  return {
    version: 2,
    rounds: ROUNDS,
    passed: hidden && complete && blocked > 0 && blocked === attempts.length,
    addressWasHidden: hidden,
    blocked,
    startingNymMs: startMs,
    attempts,
    timings,
  };
}
