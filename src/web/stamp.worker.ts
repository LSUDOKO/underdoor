import type { Hex } from "viem";
import type { Door } from "../core/door.ts";
import { findStamp } from "../core/stamp.ts";

self.onmessage = ({ data, ports }: MessageEvent<{ door: Door; id: Hex }>) =>
  ports[0]?.postMessage(findStamp(data.door, data.id));
