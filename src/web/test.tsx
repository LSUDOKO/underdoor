import { useState } from "react";
import { createRoot } from "react-dom/client";
import { createClient } from "../core/client.ts";
import { DOOR, RELAYS } from "../core/config.ts";
import { asError, createRoute, ECHO, type Trace, type Transport } from "../core/route.ts";
import { followPointer } from "./glass.ts";
import { tryToLeak } from "./leak.ts";
import { type Result, ROUNDS, readEcho, type Side, summarize, TIMED } from "./measure.ts";
import { save } from "./parts.tsx";

/**
 * Lets a visitor measure what the app claims. This page may also connect directly, which the app may not. So the direct
 * half runs first. Then the page gives that right up, starts Nym, and does the same again.
 */
async function measure(transport: Transport, say: (text: string, index: number) => void): Promise<Side> {
  const traces: Trace[] = [];
  const route = createRoute({ transport, relays: RELAYS, onTrace: (trace) => traces.push(trace) });
  const addresses: string[] = [];
  for (let round = 1; round <= ROUNDS; round++) {
    say(`Round ${round} of ${ROUNDS}`, round);
    // A new client each time, because one client downloads an envelope only once.
    const client = createClient({ route, door: DOOR });
    addresses.push(await readEcho(await route.request("echo", ECHO)));
    const [first] = await client.directory();
    // No wallet input. Both sides read a public directory entry, or the contract on an empty chain.
    await client.inboxNonce(first?.owner ?? DOOR.address);
    await client.envelopes();
  }
  return { addresses, traces };
}

const seconds = (ms: number | null) =>
  ms === null ? "No data" : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;

function TestPage() {
  const [progress, setProgress] = useState(0);
  const [now, setNow] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);

  async function run() {
    try {
      const direct = await measure(fetch, (round, i) => {
        setProgress(i - 1);
        setNow(`Directly, for comparison. ${round}.`);
      });
      setProgress(ROUNDS);
      setNow("Giving up direct connections and starting Nym. This takes 10 to 25 seconds.");
      const { connectMixnet } = await import("../core/mixnet.ts");
      const started = performance.now();
      const { transport } = await connectMixnet();
      const startMs = Math.round(performance.now() - started);
      const nym = await measure(transport, (round, i) => {
        setProgress(ROUNDS + i);
        setNow(`The same through Nym. ${round}.`);
      });
      setProgress(2 * ROUNDS + 1);
      setNow("Trying to get around Nym.");
      setResult({ direct, startMs, nym, attempts: await tryToLeak() });
    } catch (cause) {
      setError(`${asError(cause).message} Reload the page to try again.`);
    }
    setNow("");
  }

  const report = result && summarize(result);
  return (
    <main className="wrap test">
      <a className="brand" href="./">
        <img src="./mark.svg" alt="" />
        Underdoor
      </a>
      <h1>Do not believe us. Measure it.</h1>
      <p className="lead">
        Compare three BNB Chain reads with and without Nym. Check which IP the echo service sees, then test
        whether this page can bypass the mixnet.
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
          {now && (
            <div className="run-progress">
              <progress aria-label="Routing test" max={2 * ROUNDS + 2} value={progress} />
              <p role="status">{now}</p>
            </div>
          )}
          {error && (
            <p className="problem" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
      {result && report && (
        <div className="stack">
          <div className="sheet glass">
            <h2 role="status" className={report.passed ? "" : "problem"}>
              {report.passed
                ? "All three rounds passed the routing checks."
                : "Routing checks failed. Review the results before continuing."}
            </h2>
            <dl className="run-summary">
              <div>
                <dt>Distinct Nym addresses</dt>
                <dd>{new Set(result.nym.addresses).size}</dd>
              </div>
              <div>
                <dt>Bypasses blocked</dt>
                <dd>
                  {report.blocked} / {result.attempts.length}
                </dd>
              </div>
              <div>
                <dt>Nym startup</dt>
                <dd>{seconds(result.startMs)}</dd>
              </div>
            </dl>
            <ul className="attempts">
              <li data-result={report.addressWasHidden ? "blocked" : "leaked"}>
                Directly, the echo service saw {Array.from(new Set(result.direct.addresses)).join(", ")}.
                Through Nym, it saw {Array.from(new Set(result.nym.addresses)).join(", ")}.
              </li>
              <li
                data-result={
                  report.blocked > 0 && report.blocked === result.attempts.length ? "blocked" : "leaked"
                }
              >
                {report.blocked} of {result.attempts.length} attempts to get around Nym were blocked.
              </li>
            </ul>
            <p className="hint">
              We compare every Nym address with every direct address. Your entry gateway still sees your
              address and knows you use Nym.
            </p>
          </div>
          <div className="sheet glass table">
            <h2>What Nym costs in time</h2>
            <p className="hint">Median request times across three rounds. Counts show direct / Nym.</p>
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
                  const pair = report.timings[flow];
                  if (!pair) return null;
                  const { direct, nym } = pair;
                  return (
                    <tr key={flow}>
                      <td>{label}</td>
                      <td>{seconds(direct.medianMs)}</td>
                      <td>{seconds(nym.medianMs)}</td>
                      <td>{seconds(nym.slowestMs)}</td>
                      <td>
                        {direct.samples} / {nym.samples}
                      </td>
                      <td>
                        {direct.failed} / {nym.failed}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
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
            <button type="button" onClick={() => save("underdoor-test.json", report)}>
              Save the report
            </button>
            <p className="hint">
              Includes timings and bypass results. Both IP addresses, browser details and timestamps stay out
              of the file.
            </p>
          </div>
        </div>
      )}
    </main>
  );
}

followPointer();
const root = document.getElementById("app");
if (root) createRoot(root).render(<TestPage />);
