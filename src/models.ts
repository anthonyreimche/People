// People, a Safelight extension (GPL-3.0-or-later).
// The two models, both downloaded once from a fixed commit of OpenCV Zoo
// (https://github.com/opencv/opencv_zoo) and kept by Safelight, which checks
// each against its SHA-256 every time it is read:
//
// - YuNet (MIT, Shiqi Yu) finds faces and five landmarks on each.
// - SFace (Apache-2.0, Yaoyao Zhong), in its 8-bit form, turns an aligned
//   112 x 112 face into a 128-number description of who it looks like.

import type { CachedFile, CachedFileSpec, NetworkAPI } from "./safelight";

const COMMIT = "48b10fa505aeb51fbd127fc60a5c660040e823b7";
const ZOO = `https://github.com/opencv/opencv_zoo/raw/${COMMIT}/models`;

export const DETECTOR: CachedFileSpec = {
  name: "face_detection_yunet_2026may.onnx",
  url: `${ZOO}/face_detection_yunet/face_detection_yunet_2026may.onnx`,
  sha256: "ebafce4e3c118d6554634be5c27ab333b4c047a9a8c3faf1d7cf93101c22f0f0",
  bytes: 229_738,
};

export const RECOGNIZER: CachedFileSpec = {
  name: "face_recognition_sface_2021dec_int8.onnx",
  url: `${ZOO}/face_recognition_sface/face_recognition_sface_2021dec_int8.onnx`,
  sha256: "2b0e941e6f16cc048c20aee0c8e31f569118f65d702914540f7bfdc14048d78a",
  bytes: 9_896_933,
};

/** Stored with every photo's faces: descriptions made by another pair of
 *  models can't be compared with these, so such a photo is scanned again. */
export const MODEL_VERSION = "yunet-2026may+sface-2021dec-int8";

/** The origins the downloads touch: the address in the specs, and where GitHub
 *  sends it for a large file. Declared in safelight.json. */
export const MODEL_ORIGINS = ["https://github.com", "https://media.githubusercontent.com"] as const;

export interface ModelFiles {
  detector: CachedFile;
  recognizer: CachedFile;
}

export function modelFiles(network: Pick<NetworkAPI, "cachedFile">): ModelFiles {
  return { detector: network.cachedFile(DETECTOR), recognizer: network.cachedFile(RECOGNIZER) };
}

export async function modelsReady(files: ModelFiles): Promise<boolean> {
  const states = await Promise.all([files.detector.status(), files.recognizer.status()]);
  return states.every((s) => s === "ready");
}

/** Downloads whichever model is missing, reporting the progress of both as one
 *  fraction (0..1) by their sizes. */
export async function downloadModels(files: ModelFiles, onProgress: (fraction: number) => void, signal?: AbortSignal): Promise<void> {
  const total = (DETECTOR.bytes ?? 0) + (RECOGNIZER.bytes ?? 0);
  let done = 0;
  for (const [file, spec] of [
    [files.detector, DETECTOR],
    [files.recognizer, RECOGNIZER],
  ] as const) {
    if ((await file.status()) === "ready") {
      done += spec.bytes ?? 0;
      onProgress(total ? done / total : 0);
      continue;
    }
    const base = done;
    await file.download({
      ...(signal ? { signal } : {}),
      onProgress: (received) => onProgress(total ? Math.min(1, (base + received) / total) : 0),
    });
    done += spec.bytes ?? 0;
  }
  onProgress(1);
}
