import { useState } from "react";
import { createRoot } from "react-dom/client";
import { createClient } from "../core/client.ts";
import { DOOR, RELAYS } from "../core/config.ts";
import { createRoute, ECHO, type Trace, type Transport } from "../core/route.ts";
import { followPointer } from "./glass.ts";
import { type Attempt, tryToLeak } from "./leak.ts";
import { save } from "./parts.tsx";

/**
 * Lets a visitor measure what the app claims. This page may also connect directly, which the app may not. So the direct
 * half runs first. Then the page gives that right up, starts Nym, and does the same again.
 */
const ROUNDS = 3;
const TIMED = {
  directory: "Read all inboxes",
  envelopes: "Read all envelopes",
  echo: "Ask the echo service",
};

type Side = { address: string; traces: Trace[] };
type Result = { direct: Side; startMs: number; nym: Side; attempts: Attempt[] };

async function measure(transport: Transport, say: (text: string) => void): Promise<Side> {
  const traces: Trace[] = [];
  const route = createRoute({ transport, relays: RELAYS, onTrace: (trace) => traces.push(trace) });
  let address = "";
  for (let round = 1; round <= ROUNDS; round++) {
    say(`Round ${round} of ${ROUNDS}`);
    // A new client each time, because one client downloads an envelope only once.
    const client = createClient({ route, door: DOOR });
    address = (await (await route.request("echo", ECHO)).text()).trim();
    await client.directory();
    await client.envelopes();
  }
  return { address, traces };
}

const timing = (traces: Trace[], flow: string) => {
  const mine = traces.filter((trace) => trace.flow === flow);
  const ok = mine
    .filter(({ outcome }) => outcome === "ok")
    .map(({ ms }) => ms)
    .sort((a, b) => a - b);
  return {
    samples: ok.length,
    failed: mine.length - ok.length,
    medianMs: ok[Math.floor(ok.length / 2)] ?? 0,
    slowestMs: ok.at(-1) ?? 0,
  };
};
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

function TestPage() {
  const [now, setNow] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);

  async function run() {
    try {
      const direct = await measure(fetch, (round) => setNow(`Directly, for comparison. ${round}.`));
      setNow("Giving up direct connections and starting Nym. This takes 10 to 25 seconds.");
      const { connectMixnet } = await import("../core/mixnet.ts");
      const started = performance.now();
      const { transport } = await connectMixnet();
      const startMs = Math.round(performance.now() - started);
      const nym = await measure(transport, (round) => setNow(`The same through Nym. ${round}.`));
      setNow("Trying to get around Nym.");
      setResult({ direct, startMs, nym, attempts: await tryToLeak() });
    } catch (cause) {
      setError(
        `${cause instanceof Error ? cause.message : "Something went wrong."} Reload the page to try again.`,
      );
    }
    setNow("");
  }

  const blocked = result?.attempts.filter((attempt) => attempt.result === "blocked").length ?? 0;
  const hidden = result && result.nym.address !== result.direct.address;
  const passed = hidden && blocked === result.attempts.length;
  return (
    <main className="wrap test">
      <a className="brand" href="./">
        <img src="./mark.svg" alt="" />
        Underdoor
      </a>
      <h1>Do not believe us. Measure it.</h1>
      <p className="lead">
        One button compares the address servers see with and without Nym, times the same requests both ways,
        and then tries to get around Nym.
      </p>
      {!result && (
        <div className="sheet glass">
          <p>
            It takes about a minute. It sends no report and writes nothing to BNB Chain. The first half
            connects directly on purpose, so an echo service and two BNB Chain servers see your real address.
          </p>
          <button type="button" onClick={() => void run()} disabled={!!now || !!error}>
            Run the test
          </button>
          {now && <p role="status">{now}</p>}
          {error && (
            <p className="problem" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
      {result && (
        <div className="stack">
          <div className="sheet glass">
            <h2 role="status">
              {passed ? "Nym hid your address, and nothing got around it." : "Something is wrong."}
            </h2>
            <ul className="attempts">
              <li data-result={hidden ? "blocked" : "leaked"}>
                Directly, the echo service saw {result.direct.address}. Through Nym, it saw{" "}
                {result.nym.address}.
              </li>
              <li data-result={blocked === result.attempts.length ? "blocked" : "leaked"}>
                {blocked} of {result.attempts.length} attempts to get around Nym were blocked.
              </li>
            </ul>
            <p className="hint">
              This shows what these servers saw during this test. It cannot show what your entry gateway
              knows: your address, and that you use Nym.
            </p>
          </div>
          <div className="sheet glass table">
            <h2>What Nym costs in time</h2>
            <table>
              <thead>
                <tr>
                  <th>Request</th>
                  <th>Direct</th>
                  <th>Through Nym</th>
                  <th>Slowest through Nym</th>
                  <th>Samples</th>
                  <th>Failed tries</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(TIMED).map(([flow, label]) => {
                  const nym = timing(result.nym.traces, flow);
                  return (
                    <tr key={flow}>
                      <td>{label}</td>
                      <td>{seconds(timing(result.direct.traces, flow).medianMs)}</td>
                      <td>{seconds(nym.medianMs)}</td>
                      <td>{seconds(nym.slowestMs)}</td>
                      <td>{nym.samples}</td>
                      <td>{nym.failed}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="hint">Median times. Starting Nym took {seconds(result.startMs)}.</p>
          </div>
          <div className="sheet glass">
            <h2>Attempts to get around Nym</h2>
            <ul className="attempts" id="leaks">
              {result.attempts.map((attempt) => (
                <li key={attempt.host} data-result={attempt.result}>
                  {attempt.host}: {attempt.result === "blocked" ? "blocked by the page" : "LEAKED"}
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() =>
                save("underdoor-test.json", {
                  createdAt: new Date().toISOString(),
                  browser: navigator.userAgent,
                  addressThroughNym: result.nym.address,
                  addressWasHidden: hidden,
                  yourAddress: "left out",
                  startingNymMs: result.startMs,
                  attempts: result.attempts,
                  timings: Object.fromEntries(
                    Object.keys(TIMED).map((flow) => [
                      flow,
                      { direct: timing(result.direct.traces, flow), nym: timing(result.nym.traces, flow) },
                    ]),
                  ),
                })
              }
            >
              Save the report
            </button>
            <p className="hint">The file leaves your own address out, so you can publish it.</p>
          </div>
        </div>
      )}
    </main>
  );
}

followPointer();
const root = document.getElementById("app");
if (root) createRoot(root).render(<TestPage />);
