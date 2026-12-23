import * as v from "valibot";

/** Nym's public list of entry gateways, the same page its engine reads. It holds all of them. */
export const NYM_DIRECTORY = "https://validator.nymtech.net";
const LIST = `${NYM_DIRECTORY}/api/v2/unstable/nym-nodes/skimmed/entry-gateways?page=0`;

const Listing = v.object({
  nodes: v.object({
    data: v.array(
      v.object({
        entry: v.nullable(v.object({ hostname: v.nullable(v.string()), wss_port: v.nullable(v.number()) })),
      }),
    ),
  }),
});

/** Every gateway a browser can enter Nym through, as `wss://host:port`. */
export async function gatewayOrigins(): Promise<string[]> {
  const response = await fetch(LIST, { headers: { accept: "application/json" } });
  const { nodes } = v.parse(Listing, await response.json());
  const origins = nodes.data.flatMap(({ entry }) =>
    // The names go into a security policy, so anything but a plain host name is dropped.
    entry?.wss_port && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(entry.hostname ?? "")
      ? [`wss://${entry.hostname?.toLowerCase()}:${entry.wss_port}`]
      : [],
  );
  if (!origins.length) throw new Error("Nym's directory listed no gateways.");
  return [...new Set(origins)];
}

/**
 * Tightens the page policy to these gateways. A second policy can only remove rights, and nothing on the page can
 * take it back. It also applies to the worker that runs Nym, because that worker starts afterwards.
 *
 * Browsers do not apply that policy to WebRTC, which tells servers the real address. Nothing here needs WebRTC, so the
 * page gives it up.
 */
export function allowOnly(gateways: string[]): void {
  for (const name of ["RTCPeerConnection", "webkitRTCPeerConnection"])
    Reflect.deleteProperty(globalThis, name);
  const policy = document.createElement("meta");
  policy.httpEquiv = "Content-Security-Policy";
  policy.content = `connect-src ${NYM_DIRECTORY} ${gateways.join(" ")}`;
  document.head.append(policy);
}
