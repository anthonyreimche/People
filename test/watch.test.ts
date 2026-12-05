// Photos imported while the extension runs, for scanning as they arrive.

import { describe, expect, it } from "vitest";
import { ImportQueue, drawable } from "../src/watch";

const photo = (id: string, extra: Partial<{ dateImported: number; thumbnailUrl: string | null; decodeError: string; metadataPending: true }> = {}) => ({
  id,
  dateImported: 1_000,
  thumbnailUrl: `blob:${id}`,
  ...extra,
});

describe("ImportQueue", () => {
  it("never queues what was there when it started", () => {
    const q = new ImportQueue(["a"], 0);
    expect(q.update([photo("a")], true)).toEqual([]);
  });

  it("queues a new photo once its picture is made", () => {
    const q = new ImportQueue([], 0);
    expect(q.update([photo("a", { thumbnailUrl: null })], true)).toEqual([]);
    expect(q.update([photo("a")], true)).toEqual(["a"]);
    expect(q.update([photo("a")], true)).toEqual([]);
  });

  it("waits for a RAW's metadata and passes over a photo that couldn't be decoded", () => {
    const q = new ImportQueue([], 0);
    expect(q.update([photo("a", { metadataPending: true }), photo("b", { decodeError: "bad" })], true)).toEqual([]);
    expect(q.update([photo("a")], true)).toEqual(["a"]);
  });

  it("ignores photos imported before the cut-off, as when an old project opens", () => {
    const q = new ImportQueue([], 5_000);
    expect(q.update([photo("old", { dateImported: 4_000 }), photo("new", { dateImported: 6_000 })], true)).toEqual(["new"]);
  });

  it("doesn't queue what arrives while the preference is off, even once it is on", () => {
    const q = new ImportQueue([], 0);
    expect(q.update([photo("a")], false)).toEqual([]);
    expect(q.update([photo("a"), photo("b")], true)).toEqual(["b"]);
  });

  it("drops a photo that left before it was ready", () => {
    const q = new ImportQueue([], 0);
    q.update([photo("a", { thumbnailUrl: null })], true);
    expect(q.update([], true)).toEqual([]);
    expect(q.update([photo("a")], true)).toEqual([]);
  });

  it("knows a drawable photo", () => {
    expect(drawable(photo("a"))).toBe(true);
    expect(drawable(photo("a", { thumbnailUrl: null }))).toBe(false);
  });
});
