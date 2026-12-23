import { allowOnly } from "../../src/core/gateways.ts";

declare global {
  interface Window {
    /** Added by the test. It works outside the page, so the page keeps its real security policy. */
    throughTheTest: (url: string, body: string) => Promise<string>;
  }
}

/** Stands in for the mixnet in UI tests. The test plays each remote host. */
export const connectMixnet = async () => {
  allowOnly(["wss://gateway.test:9001"]);
  return async (url: string, init?: RequestInit) =>
    new Response(await window.throughTheTest(url, `${init?.body ?? ""}`));
};
