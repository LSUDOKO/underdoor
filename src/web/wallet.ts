import * as v from "valibot";
import {
  type Address,
  getTypesForEIP712Domain,
  type Hex,
  isAddress,
  isHex,
  numberToHex,
  serializeTypedData,
  type TypedDataDefinition,
} from "viem";
import { bscTestnet } from "viem/chains";
import type { Signer } from "../core/client.ts";
import { DOOR } from "../core/config.ts";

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

/** Wallets refuse to sign for a chain they are not on. */
async function useOurChain(wallet: Provider): Promise<void> {
  const chainId = numberToHex(DOOR.chainId);
  try {
    await wallet.request({ method: "wallet_switchEthereumChain", params: [{ chainId }] });
  } catch (error) {
    const unknownChain =
      typeof error === "object" && error !== null && "code" in error && error.code === 4902;
    if (!unknownChain) throw error;
    const { name, nativeCurrency, rpcUrls, blockExplorers } = bscTestnet;
    const chain = {
      chainId,
      chainName: name,
      nativeCurrency,
      rpcUrls: rpcUrls.default.http,
      blockExplorerUrls: [blockExplorers.default.url],
    };
    await wallet.request({ method: "wallet_addEthereumChain", params: [chain] });
  }
}

export async function browserWallet(): Promise<Signer> {
  const wallet = provider();
  const [address] = v.parse(Accounts, await wallet.request({ method: "eth_requestAccounts" }));
  if (!address) throw new Error("The wallet did not share an account.");
  await useOurChain(wallet);
  return {
    address,
    async signTypedData(data) {
      // A wallet signs this JSON as it is. Without the domain's own type, viem would send an empty domain.
      const types = { EIP712Domain: getTypesForEIP712Domain({ domain: data.domain }), ...data.types };
      const typed: TypedDataDefinition = { ...data, types };
      return v.parse(
        Signature,
        await wallet.request({
          method: "eth_signTypedData_v4",
          params: [address, serializeTypedData(typed)],
        }),
      );
    },
  };
}
