// People, a Safelight extension (GPL-3.0-or-later).
// Messages between the window and the face models' worker.

import type { ScanSettings, ScannedFace } from "./pipeline";

export type WorkerRequest =
  | {
      kind: "init";
      ortUrl: string;
      wasmBase: string;
      threads: number;
      initTimeoutMs: number;
      detector: ArrayBuffer;
      recognizer: ArrayBuffer;
    }
  | {
      kind: "scan";
      id: number;
      /** Linear light, RGBA floats: the frame as Safelight draws it. */
      frame: Float32Array;
      width: number;
      height: number;
      settings: ScanSettings;
    };

export type WorkerReply =
  | { kind: "ready" }
  | { kind: "faces"; id: number; width: number; height: number; faces: ScannedFace[] }
  | { kind: "error"; id?: number; message: string };
