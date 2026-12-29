import type { Door } from "../../src/core/door.ts";

/** The first contract the first anvil account deploys always gets this address. */
export const DOOR: Door = {
  address: "0x5FbDB2315678afecb367f032d93F642f64180aa3",
  chainId: 31337,
  stampBits: 8,
};
export const BACKUP = "https://backup.test";
export const RELAYS = ["https://relay.test", BACKUP] as const;
export const PAGE = "https://page.test";
