import type { Hex } from "viem";
import type { Door } from "../core/door.ts";
import { findStamp } from "../core/stamp.ts";

self.onmessage = ({ data }: MessageEvent<{ door: Door; id: Hex }>) =>
  self.postMessage(findStamp(data.door, data.id));
