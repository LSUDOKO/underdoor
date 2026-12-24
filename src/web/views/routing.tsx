import { useState } from "react";
import { RELAY } from "../../core/config.ts";
import { ECHO, FLOWS, type Flow, RPC_HOSTS, SPONSOR, type Trace } from "../../core/route.ts";
import { explain, type Session } from "../session.ts";

const CLEARNET = [
  {
    what: "Loading this page",
    host: "The web host",
    why: "The browser must fetch the page before Nym can start. Run a local copy to avoid it.",
  },
  {
    what: "Nym's network directory",
    host: "validator.nymtech.net",
    why: "The tunnel needs a map of the mixnet, and refreshes it now and then. The page also reads which gateways exist.",
  },
  {
    what: "Entry gateway",
    host: "A Nym node, over a WebSocket",
    why: "It carries the encrypted packets. It sees your IP address but not where the packets go.",
  },
  {
    what: "Our relay posting to BNB Chain",
    host: "bsc-testnet-rpc.publicnode.com",
    why: "The relay is a server. BNB Chain sees Cloudflare's address there, not yours.",
  },
  {
    what: "Wallet extension, only when a project signs with one",
    host: "Chosen by the wallet",
    why: "Extensions run outside the page. Reporters never use one.",
  },
];

const HOSTS: Record<(typeof FLOWS)[Flow]["to"], string> = {
  rpc: RPC_HOSTS.map((url) => new URL(url).host).join(", "),
  primary: new URL(RPC_HOSTS[0]).host,
  relay: new URL(RELAY).host,
  sponsor: new URL(SPONSOR).host,
  echo: new URL(ECHO).host,
};

const median = (values: number[]) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];

type Attempt = { host: string; result: "blocked" | "leaked" };

/** Tries plain fetch on purpose. The page policy has to refuse, and the browser has to say that is why. */
async function tryToLeak(): Promise<Attempt[]> {
  const blocked = new Set<string>();
  const onViolation = (event: SecurityPolicyViolationEvent) => {
    if (URL.canParse(event.blockedURI)) blocked.add(new URL(event.blockedURI).href);
  };
  addEventListener("securitypolicyviolation", onViolation);
  const urls = [...RPC_HOSTS, RELAY, SPONSOR, ECHO];
  // The last one uses the port of Nym gateways, on a host that is not one.
  const sockets = [...RPC_HOSTS, `${RPC_HOSTS[0]}:9001`].map((url) => url.replace("https:", "wss:"));
  await Promise.allSettled(urls.map((url) => fetch(url, { mode: "no-cors" })));
  for (const url of sockets) {
    try {
      new WebSocket(url).close();
    } catch {
      // Some browsers throw here, others only report the violation.
    }
  }
  await new Promise((done) => setTimeout(done, 100));
  removeEventListener("securitypolicyviolation", onViolation);
  const webRtc: Attempt = {
    host: "Any host by WebRTC",
    result: "RTCPeerConnection" in globalThis ? "leaked" : "blocked",
  };
  const direct = [...urls, ...sockets].map((url): Attempt => {
    const { host, href, protocol } = new URL(url);
    const name = protocol === "wss:" ? `${host} by WebSocket` : host;
    return { host: name, result: blocked.has(href) ? "blocked" : "leaked" };
  });
  return [...direct, webRtc];
}

export function RoutingView({ session, traces }: { session: Session | null; traces: Trace[] }) {
  const [ip, setIp] = useState("");
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [broken, setBroken] = useState<{ asked: string; attempts: Attempt[] } | null>(null);
  const [armed, setArmed] = useState(false);

  async function breakNym() {
    if (!session) return;
    session.cut("now");
    const asked = await session.route.request("echo", ECHO).then(
      () => "It got an answer. That must not happen.",
      (error: unknown) => explain(error),
    );
    setBroken({ asked, attempts: await tryToLeak() });
  }

  async function askEcho() {
    if (!session) return;
    setIp("Asking through Nym.");
    try {
      const response = await session.route.request("echo", ECHO);
      setIp(`api.ipify.org saw ${await response.text()}. Compare it with your own address.`);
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
                setArmed(true);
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
              <li data-result="blocked">Through Nym: {broken.asked}</li>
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
            </tr>
          </thead>
          <tbody>
            {Object.entries(FLOWS).map(([flow, { label, to }]) => {
              const mine = traces.filter((trace) => trace.flow === flow);
              const time = median(mine.filter((trace) => trace.outcome === "ok").map((trace) => trace.ms));
              return (
                <tr key={flow}>
                  <td>{label}</td>
                  <td>{HOSTS[to]}</td>
                  <td>{mine.length}</td>
                  <td>{mine.filter((trace) => trace.outcome === "failed").length}</td>
                  <td>{time === undefined ? "Not used yet" : `${(time / 1000).toFixed(1)} s`}</td>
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
              <th>Reason</th>
            </tr>
          </thead>
          <tbody>
            {CLEARNET.map(({ what, host, why }) => (
              <tr key={what}>
                <td>{what}</td>
                <td>{host}</td>
                <td>{why}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
