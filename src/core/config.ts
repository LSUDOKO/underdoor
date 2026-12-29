import type { Door } from "./door.ts";

/** Filled in by `bun run deploy:contract`. */
export const DOOR: Door = {
  address: "0xc0b80e76efbff43f5e6a6fca3d40030dadccd050",
  chainId: 97,
  stampBits: 20,
};
export const BACKUP = "https://underdoor-relay-backup.adoranto737.workers.dev";
/** Relays in the order they are asked. The next one is asked only when one fails. Run your own: `bun run relay`. */
export const RELAYS = ["https://underdoor-relay.adoranto737.workers.dev", BACKUP] as const;
export const PAGE = "https://underdoor.adoranto737.workers.dev";
