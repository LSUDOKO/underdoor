import { useState } from "react";
import { CONNECTIONS, DIRECT, THROUGH_NYM } from "../../core/connections.ts";
import { ECHO, type Trace } from "../../core/route.ts";
import { type Attempt, tryToLeak } from "../leak.ts";
import { median, readEcho } from "../measure.ts";
import { save } from "../parts.tsx";
import { explain, OFFLINE, type Session } from "../session.ts";

export function RoutingView({ session, traces }: { session: Session | null; traces: Trace[] }) {
  const [ip, setIp] = useState("");
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [broken, setBroken] = useState<{ answered: boolean; asked: string; attempts: Attempt[] } | null>(
    null,
  );
  /** How many requests had ended when the break was prepared. The next envelope after that uses it up. */
  const [armedAt, setArmedAt] = useState(Number.POSITIVE_INFINITY);
  const armed = armedAt <= traces.length && !traces.slice(armedAt).some(({ flow }) => flow === "drop");

  async function breakNym() {
    if (!session) return;
    session.cut("now");
    const asked = await session.route.request("echo", ECHO).then(
      () => ({ answered: true, asked: "Unexpected response after stopping Nym." }),
      (error: unknown) => ({ answered: false, asked: explain(error) }),
    );
    setBroken({ ...asked, attempts: await tryToLeak() });
  }

  async function askEcho() {
    if (!session) return;
    setIp("Asking through Nym.");
    try {
      const response = await session.route.request("echo", ECHO);
      setIp(`api.ipify.org saw ${await readEcho(response)}. Compare it with your own address.`);
    } catch (error) {
      setIp(explain(error));
    }
  }

  return (
    <div className="stack">
      <div className="columns">
        <div className="sheet glass">
          <h2>Which address do servers see?</h2>
          <p>Asks a public service, through Nym, which IP address the request came from.</p>
          <button type="button" onClick={() => void askEcho()} disabled={!session}>
            Ask an echo service
          </button>
          {ip && <p role="status">{ip}</p>}
        </div>
        <div className="sheet glass">
          <h2>Can this page go around Nym?</h2>
          <p>
            Sends plain requests, WebSockets and WebRTC to every server the app uses. All of them must fail.
          </p>
          <button type="button" onClick={() => void tryToLeak().then(setAttempts)} disabled={!session}>
            Try to leak
          </button>
          {attempts.length > 0 && (
            <ul className="attempts" id="leaks" role="status">
              {attempts.map(({ host, result }) => (
                <li key={host} data-result={result}>
                  {host}: {result === "blocked" ? "blocked by the page" : "LEAKED"}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="sheet glass">
          <h2>What if Nym stops?</h2>
          <p>Stops Nym for real, asks the echo service again, then tries to go around it.</p>
          <div className="row">
            <button type="button" onClick={() => void breakNym()} disabled={!session}>
              Break Nym now
            </button>
            <button
              type="button"
              className="plain"
              disabled={!session || armed}
              onClick={() => {
                session?.cut("next envelope");
                setArmedAt(traces.length);
              }}
            >
              Break it when my next message goes out
            </button>
          </div>
          {armed && (
            <p className="hint" role="status">
              Now <a href="#report">write a report</a> and send it. Nym will stop at that moment. Your text
              stays, and sending it again connects through another exit.
            </p>
          )}
          {broken && (
            <ul className="attempts" role="status">
              <li data-result={broken.answered ? "leaked" : "blocked"}>Through Nym: {broken.asked}</li>
              <li
                data-result={
                  broken.attempts.every(({ result }) => result === "blocked") ? "blocked" : "leaked"
                }
              >
                Around Nym: {broken.attempts.filter(({ result }) => result === "blocked").length} of{" "}
                {broken.attempts.length} attempts blocked
              </li>
            </ul>
          )}
        </div>
      </div>
      <div className="sheet glass table">
        <h2>Through the mixnet</h2>
        <table>
          <thead>
            <tr>
              <th>Request</th>
              <th>Allowed hosts</th>
              <th>Sent</th>
              <th>Failed</th>
              <th>Median time</th>
              <th>What the server learns</th>
            </tr>
          </thead>
          <tbody>
            {THROUGH_NYM.map(({ flow, what, hosts, when, reveals }) => {
              const mine = traces.filter((trace) => trace.flow === flow);
              const time = median(mine.filter((trace) => trace.outcome === "ok").map((trace) => trace.ms));
              return (
                <tr key={flow}>
                  <td>{what}</td>
                  <td>{hosts.join(", ")}</td>
                  <td>{mine.length}</td>
                  <td>{mine.filter((trace) => trace.outcome === "failed").length}</td>
                  <td>
                    {time === null
                      ? mine.length
                        ? "No successes"
                        : "Not used yet"
                      : `${(time / 1000).toFixed(1)} s`}
                  </td>
                  <td>
                    {reveals}. <span className="hint">{when}.</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="sheet glass table">
        <h2>Not through the mixnet</h2>
        <table>
          <thead>
            <tr>
              <th>Connection</th>
              <th>Host</th>
              <th>Whose</th>
              <th>What it reveals</th>
            </tr>
          </thead>
          <tbody>
            {DIRECT.filter(({ hosts }) => !(OFFLINE && hosts[0] === "The web host")).map(
              ({ what, hosts, from, when, reveals }) => (
                <tr key={what}>
                  <td>{what}</td>
                  <td>{hosts.join(", ")}</td>
                  <td>{from}</td>
                  <td>
                    {reveals}. <span className="hint">{when}.</span>
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
        <p>
          That is the whole list. The file adds every request this tab has made, with its duration and result.
          It omits timestamps and error messages. Request order can still reveal activity.
        </p>
        <button
          type="button"
          className="plain"
          onClick={() =>
            save("underdoor-connections.json", {
              connections: CONNECTIONS,
              requests: traces.map(({ flow, host, ms, outcome }) => ({ flow, host, ms, outcome })),
            })
          }
        >
          Save the list
        </button>
      </div>
    </div>
  );
}
