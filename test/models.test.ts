// The two models the extension downloads: their pins, where they come from and
// that the manifest lets the download through.

import { describe, expect, it, vi } from "vitest";
import manifest from "../safelight.json";
import { DETECTOR, MODEL_ORIGINS, MODEL_VERSION, RECOGNIZER, downloadModels, modelFiles, modelsReady } from "../src/models";
import type { CachedFile } from "../src/safelight";

describe("model pins", () => {
  it("pins each file by SHA-256 and size", () => {
    for (const spec of [DETECTOR, RECOGNIZER]) {
      expect(spec.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(spec.bytes).toBeGreaterThan(0);
    }
    expect(DETECTOR.sha256).toBe("ebafce4e3c118d6554634be5c27ab333b4c047a9a8c3faf1d7cf93101c22f0f0");
    expect(DETECTOR.bytes).toBe(229_738);
    expect(RECOGNIZER.sha256).toBe("2b0e941e6f16cc048c20aee0c8e31f569118f65d702914540f7bfdc14048d78a");
    expect(RECOGNIZER.bytes).toBe(9_896_933);
  });

  it("fetches from a fixed commit, never a moving branch", () => {
    for (const spec of [DETECTOR, RECOGNIZER]) {
      expect(spec.url).toMatch(/^https:\/\/github\.com\/opencv\/opencv_zoo\/raw\/[0-9a-f]{40}\/models\//);
      expect(spec.url.endsWith(spec.name)).toBe(true);
    }
  });

  it("names the files apart", () => {
    expect(new Set([DETECTOR.name, RECOGNIZER.name]).size).toBe(2);
  });

  it("declares the origins of the download, with a reason", () => {
    expect(manifest.permissions.network).toEqual([...MODEL_ORIGINS]);
    expect(new URL(DETECTOR.url).origin).toBe(MODEL_ORIGINS[0]);
    expect(manifest.permissions.reason.length).toBeGreaterThan(10);
  });

  it("stamps what the models are on every kept face", () => {
    expect(MODEL_VERSION).toContain("yunet");
    expect(MODEL_VERSION).toContain("sface");
  });
});

function file(state: "missing" | "ready", total: number): CachedFile & { downloads: number } {
  const f = {
    downloads: 0,
    status: vi.fn(async () => state),
    download: vi.fn(async (opts?: { onProgress?(received: number, total: number): void }) => {
      f.downloads++;
      opts?.onProgress?.(total / 2, total);
      opts?.onProgress?.(total, total);
      state = "ready";
    }),
    load: vi.fn(async () => new ArrayBuffer(1)),
    remove: vi.fn(async () => undefined),
  };
  return f;
}

describe("modelFiles", () => {
  it("asks the network for each file by its spec", () => {
    const cachedFile = vi.fn((spec: unknown) => ({ spec }) as unknown as CachedFile);
    modelFiles({ cachedFile });
    expect(cachedFile.mock.calls.map((c) => c[0])).toEqual([DETECTOR, RECOGNIZER]);
  });

  it("is ready only with both kept", async () => {
    expect(await modelsReady({ detector: file("ready", 1), recognizer: file("ready", 1) })).toBe(true);
    expect(await modelsReady({ detector: file("ready", 1), recognizer: file("missing", 1) })).toBe(false);
  });

  it("downloads only what is missing and reports one rising fraction", async () => {
    const detector = file("ready", DETECTOR.bytes ?? 0);
    const recognizer = file("missing", RECOGNIZER.bytes ?? 0);
    const seen: number[] = [];
    await downloadModels({ detector, recognizer }, (f) => seen.push(f));
    expect(detector.downloads).toBe(0);
    expect(recognizer.downloads).toBe(1);
    expect(seen[seen.length - 1]).toBe(1);
    expect([...seen].sort((a, b) => a - b)).toEqual(seen);
    expect(Math.max(...seen)).toBeLessThanOrEqual(1);
  });

  it("passes the abort signal on", async () => {
    const detector = file("missing", 1);
    const controller = new AbortController();
    await downloadModels({ detector, recognizer: file("ready", 1) }, () => undefined, controller.signal);
    expect(vi.mocked(detector.download).mock.calls[0][0]?.signal).toBe(controller.signal);
  });
});
