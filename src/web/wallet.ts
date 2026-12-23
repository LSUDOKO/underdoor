import * as v from "valibot";
import { type Address, type Hex, isAddress, isHex, serializeTypedData } from "viem";
import type { Signer } from "../core/client.ts";

/**
 * Uses a browser wallet to sign one message. This is the single step that touches software outside the page's control:
 * the extension talks to its own servers on the clearnet. Only a project's public owner account is ever used here.
 */
type Provider = { request: (call: { method: string; params?: unknown[] }) => Promise<unknown> };

const Accounts = v.pipe(
  v.array(v.custom<Address>((x) => typeof x === "string" && isAddress(x))),
  v.minLength(1, "The wallet did not share an account."),
);
const Signature = v.custom<Hex>((x) => isHex(x), "The wallet did not sign.");

function provider(): Provider {
  const injected = "ethereum" in window ? window.ethereum : undefined;
  if (typeof injected === "object" && injected !== null && "request" in injected) return injected as Provider;
  throw new Error("No browser wallet was found. Install one, or open a practice inbox.");
}

export async function browserWallet(): Promise<Signer> {
  const wallet = provider();
  const [address] = v.parse(Accounts, await wallet.request({ method: "eth_requestAccounts" }));
  if (!address) throw new Error("The wallet did not share an account.");
  return {
    address,
    signTypedData: async (data) =>
      v.parse(
        Signature,
        await wallet.request({ method: "eth_signTypedData_v4", params: [address, serializeTypedData(data)] }),
      ),
  };
}
