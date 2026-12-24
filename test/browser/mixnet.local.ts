import { allowOnly } from "../../src/core/gateways.ts";
import type { Mixnet } from "../../src/core/mixnet.ts";

declare global {
  interface Window {
    /** Added by the test. It works outside the page, so the page keeps its real security policy. */
    throughTheTest: (url: string, body: string, exit: number) => Promise<string>;
  }
}

/** Stands in for the mixnet in UI tests. The test plays each remote host and sees which exit a request used. */
export const connectMixnet = async (): Promise<Mixnet> => {
  allowOnly(["wss://gateway.test:9001"]);
  let exit = 1;
  let up = true;
  return {
    async transport(url, init) {
      await Promise.resolve(); // As in the real one, a cut right after the call still stops the request.
      if (!up) throw new Error("Nym stopped. Nothing was sent another way.");
      return new Response(await window.throughTheTest(url, `${init?.body ?? ""}`, exit));
    },
    cut() {
      up = false;
    },
    async renew() {
      exit++;
      up = true;
    },
  };
};
