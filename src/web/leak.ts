import { RELAYS } from "../core/config.ts";
import { ECHO, RPC_HOSTS, SPONSOR } from "../core/route.ts";

export type Attempt = { host: string; result: "blocked" | "leaked" };

/** Tries plain fetch on purpose. The page policy has to refuse, and the browser has to say that is why. */
export async function tryToLeak(): Promise<Attempt[]> {
  const blocked = new Set<string>();
  const onViolation = (event: SecurityPolicyViolationEvent) => {
    if (URL.canParse(event.blockedURI)) blocked.add(new URL(event.blockedURI).href);
  };
  addEventListener("securitypolicyviolation", onViolation);
  const urls = [...RPC_HOSTS, ...RELAYS, SPONSOR, ECHO];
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
