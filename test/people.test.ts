// The people: scanning photos once, grouping, naming into keywords, merging,
// taking a face out, setting a person aside, and what is kept for next time.

import { describe, expect, it } from "vitest";
import { decodePhotoFaces } from "../src/data/photo-faces";
import { MODEL_VERSION } from "../src/models";
import { People } from "../src/people";
import { rig, showEach } from "./support/people-rig";

const named = (r: ReturnType<typeof rig>) => r.people.view.named;

describe("scanning", () => {
  it("keeps each photo's faces with it, and the groups follow", async () => {
    const r = rig(4);
    showEach(r, 0, ["p1", "p2", "p3"]);
    showEach(r, 1, ["p3", "p4"]);
    const summary = await r.people.scan(r.ids);
    expect(summary).toMatchObject({ scanned: 4, faces: 5, failed: 0, cancelled: false });
    const kept = decodePhotoFaces(r.data.get("p3") ?? null);
    expect(kept?.model).toBe(MODEL_VERSION);
    expect(kept?.faces).toHaveLength(2);
    // The first face's box in the 1000 x 500 frame: x 0, y 5, 40 x 40.
    expect(kept?.faces[0].box.map((v) => Math.round(v * 1000) / 1000)).toEqual([0, 0.01, 0.04, 0.08]);
    expect(r.people.view.unnamed.map((v) => v.photoIds.length)).toEqual([3, 2]);
  });

  it("scans a photo once", async () => {
    const r = rig(2);
    showEach(r, 0, ["p1", "p2"]);
    await r.people.scan(r.ids);
    const again = await r.people.scan(r.ids);
    expect(again).toMatchObject({ scanned: 0, alreadyScanned: 2 });
    expect(r.engine.scans).toBe(2);
  });

  it("remembers a photo with no faces as scanned", async () => {
    const r = rig(1);
    await r.people.scan(["p1"]);
    expect(r.people.isScanned("p1")).toBe(true);
    expect(decodePhotoFaces(r.data.get("p1") ?? null)?.faces).toEqual([]);
  });

  it("reads what was kept on the next start, and scans a model change again", async () => {
    const r = rig(3);
    showEach(r, 0, ["p1", "p2", "p3"]);
    await r.people.scan(r.ids);
    const next = new People(r.host, r.engine);
    await next.sync();
    expect(next.view.unnamed).toHaveLength(1);
    expect(next.view.unnamed[0].photoIds).toHaveLength(3);
    r.data.set("p1", new Uint8Array([1, 2, 3]));
    const later = new People(r.host, r.engine);
    await later.sync();
    expect(later.isScanned("p1")).toBe(false);
  });

  it("counts a photo that can't be drawn as failed and goes on", async () => {
    const r = rig(3);
    showEach(r, 0, ["p1", "p2", "p3"]);
    r.undrawable.add("p2");
    const summary = await r.people.scan(r.ids);
    expect(summary).toMatchObject({ scanned: 2, failed: 1 });
    expect(summary.firstError).toMatch(/couldn't draw/);
  });

  it("stops when the models fail photo after photo", async () => {
    const r = rig(6);
    r.engine.fail("the models wouldn't load");
    await expect(r.people.scan(r.ids)).rejects.toThrow(/wouldn't load/);
    expect(r.engine.scans).toBe(3);
    expect(r.people.busy).toBe(false);
  });

  it("stops between photos when cancelled and keeps what it read", async () => {
    const r = rig(5);
    showEach(r, 0, r.ids);
    const controller = new AbortController();
    const summary = await r.people.scan(r.ids, { signal: controller.signal, onProgress: (p) => p.done === 2 && controller.abort() });
    expect(summary.cancelled).toBe(true);
    expect(summary.scanned).toBe(2);
    expect(r.people.isScanned("p2")).toBe(true);
    expect(r.people.isScanned("p3")).toBe(false);
  });

  it("reports progress for each photo", async () => {
    const r = rig(3);
    const seen: number[] = [];
    await r.people.scan(r.ids, { onProgress: (p) => seen.push(p.done) });
    expect(seen).toEqual([1, 2, 3]);
  });

  it("won't run two scans at once", async () => {
    const r = rig(2);
    const first = r.people.scan(r.ids);
    await expect(r.people.scan(r.ids)).rejects.toThrow(/already/);
    await first;
  });
});

describe("hiding people seen once", () => {
  it("leaves out an unnamed person in fewer photos than the preference, and counts them", async () => {
    const r = rig(4, { minPhotos: 2 });
    showEach(r, 0, ["p1", "p2"]);
    showEach(r, 1, ["p3"]);
    showEach(r, 2, ["p4"]);
    await r.people.scan(r.ids);
    expect(r.people.view.unnamed).toHaveLength(1);
    expect(r.people.view.hidden).toBe(2);
    expect([...r.people.view.unnamedFaces.keys()].sort()).toEqual(["p1", "p2"]);
  });
});

describe("naming", () => {
  async function scanned() {
    const r = rig(5);
    showEach(r, 0, ["p1", "p2", "p3"]);
    showEach(r, 1, ["p4", "p5"]);
    await r.people.scan(r.ids);
    return r;
  }

  it("writes the keyword on each photo the person is in, in the People|Name form", async () => {
    const r = await scanned();
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    expect(r.calls).toEqual(["[naming of “Anna”]", "add People|Anna to p1,p2,p3"]);
    expect([...(r.keywords.get("p2") ?? [])]).toEqual(["People|Anna"]);
    expect([...(r.keywords.get("p4") ?? [])]).toEqual([]);
    expect(named(r).map((v) => v.name)).toEqual(["Anna"]);
    expect(named(r)[0].keyword).toBe("People|Anna");
  });

  it("writes the plain name when the preference says so", async () => {
    const r = rig(2, { keywordForm: "plain" });
    showEach(r, 0, r.ids);
    await r.people.scan(r.ids);
    await r.people.name(r.people.view.unnamed[0].key, " Anna ");
    expect([...(r.keywords.get("p1") ?? [])]).toEqual(["Anna"]);
  });

  it("holds the faces to the person, so the name survives the next start", async () => {
    const r = await scanned();
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    const next = new People(r.host, r.engine);
    await next.sync();
    expect(next.view.named.map((v) => [v.name, v.photoIds.length])).toEqual([["Anna", 3]]);
    expect(next.view.unnamed).toHaveLength(1);
  });

  it("renames by swapping the keyword on the person's photos", async () => {
    const r = await scanned();
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    await r.people.name(named(r)[0].key, "Ann");
    expect([...(r.keywords.get("p1") ?? [])]).toEqual(["People|Ann"]);
    expect(named(r)).toHaveLength(1);
  });

  it("joins the person who already has that name instead of making a second", async () => {
    const r = await scanned();
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    await r.people.name(r.people.view.unnamed[0].key, "anna");
    expect(named(r)).toHaveLength(1);
    expect(named(r)[0].photoIds.sort()).toEqual(["p1", "p2", "p3", "p4", "p5"]);
    expect([...(r.keywords.get("p5") ?? [])]).toEqual(["People|Anna"]);
  });

  it("does nothing for an empty name or the same name", async () => {
    const r = await scanned();
    await r.people.name(r.people.view.unnamed[0].key, "   ");
    expect(r.calls).toEqual([]);
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    r.calls.length = 0;
    await r.people.name(named(r)[0].key, "Anna");
    expect(r.calls).toEqual([]);
  });

  it("keeps a | in a name out of the keyword's path", async () => {
    const r = rig(1);
    showEach(r, 0, ["p1"]);
    await r.people.scan(r.ids);
    await r.people.name(r.people.view.unnamed[0].key, "A | B");
    expect([...(r.keywords.get("p1") ?? [])]).toEqual(["People|A B"]);
  });
});

describe("new faces after a name", () => {
  async function withAnna(autoTag: boolean) {
    const r = rig(4, { autoTag });
    showEach(r, 0, ["p1", "p2"]);
    await r.people.scan(["p1", "p2"]);
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    showEach(r, 0, ["p3"]);
    showEach(r, 5, ["p4"]);
    r.calls.length = 0;
    await r.people.scan(["p3", "p4"]);
    return r;
  }

  it("gives a new face that matches a named person their keyword", async () => {
    const r = await withAnna(true);
    expect(r.calls).toEqual(["[keywording of a new face as “Anna”]", "add People|Anna to p3"]);
    expect(named(r)[0].photoIds.sort()).toEqual(["p1", "p2", "p3"]);
    expect(r.people.view.unnamed).toHaveLength(1);
  });

  it("only groups it with the unnamed when the preference is off", async () => {
    const r = await withAnna(false);
    expect(r.calls).toEqual([]);
    expect(named(r)[0].photoIds).toHaveLength(2);
    expect(r.people.view.unnamed).toHaveLength(2);
  });
});

describe("merging", () => {
  async function three() {
    const r = rig(6);
    showEach(r, 0, ["p1", "p2"]);
    showEach(r, 1, ["p3", "p4"]);
    showEach(r, 2, ["p5", "p6"]);
    await r.people.scan(r.ids);
    return r;
  }

  it("joins two unnamed groups into one that stays together", async () => {
    const r = await three();
    const [a, b] = r.people.view.unnamed;
    await r.people.merge(a.key, b.key);
    expect(r.people.view.unnamed.map((v) => v.photoIds.length).sort()).toEqual([2, 4]);
    const next = new People(r.host, r.engine);
    await next.sync();
    expect(next.view.unnamed.map((v) => v.photoIds.length).sort()).toEqual([2, 4]);
  });

  it("gives a named person the faces of the group merged into them, and their keyword", async () => {
    const r = await three();
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    const anna = named(r)[0];
    const other = r.people.view.unnamed[0];
    r.calls.length = 0;
    await r.people.merge(other.key, anna.key);
    expect(named(r)).toHaveLength(1);
    expect(named(r)[0].photoIds).toHaveLength(4);
    expect(r.calls).toEqual(["[merge of “an unnamed person” into “Anna”]", `add People|Anna to ${[...other.photoIds, ...anna.photoIds].join(",")}`]);
  });

  it("takes the name when a named person is merged into an unnamed group", async () => {
    const r = await three();
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    await r.people.merge(named(r)[0].key, r.people.view.unnamed[0].key);
    expect(named(r).map((v) => v.name)).toEqual(["Anna"]);
    expect(named(r)[0].photoIds).toHaveLength(4);
  });

  it("when two named people are one, the one merged into keeps its name and the other's keyword goes", async () => {
    const r = await three();
    await r.people.name(r.people.view.unnamed[0].key, "Ann");
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    const ann = named(r).find((v) => v.name === "Ann");
    const anna = named(r).find((v) => v.name === "Anna");
    expect(ann && anna).toBeTruthy();
    if (!ann || !anna) return;
    await r.people.merge(ann.key, anna.key);
    expect(named(r).map((v) => v.name)).toEqual(["Anna"]);
    for (const id of ann.photoIds) expect([...(r.keywords.get(id) ?? [])]).toEqual(["People|Anna"]);
  });

  it("ignores a merge of a row into itself or a row that is gone", async () => {
    const r = await three();
    const key = r.people.view.unnamed[0].key;
    await r.people.merge(key, key);
    await r.people.merge(key, "nope");
    expect(r.people.view.unnamed).toHaveLength(3);
  });
});

describe("taking a face out", () => {
  it("makes it a person of its own and drops the keyword from a photo with no other face of theirs", async () => {
    const r = rig(3);
    showEach(r, 0, ["p1", "p2", "p3"]);
    await r.people.scan(r.ids);
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    const anna = named(r)[0];
    const wrong = anna.faces.find((f) => f.photoId === "p2");
    expect(wrong).toBeDefined();
    if (!wrong) return;
    await r.people.removeFace(wrong);
    expect([...(r.keywords.get("p2") ?? [])]).toEqual([]);
    expect([...(r.keywords.get("p1") ?? [])]).toEqual(["People|Anna"]);
    expect(named(r)[0].photoIds.sort()).toEqual(["p1", "p3"]);
    expect(r.people.view.unnamed.flatMap((v) => v.photoIds)).toEqual(["p2"]);
  });

  it("keeps the keyword on a photo that has another face of the person", async () => {
    const r = rig(2);
    r.shows.set("p1", [{ look: 0 }, { look: 0, variant: 1 }]);
    r.shows.set("p2", [{ look: 0, variant: 2 }]);
    await r.people.scan(r.ids);
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    await r.people.removeFace({ photoId: "p1", index: 0 });
    expect([...(r.keywords.get("p1") ?? [])]).toEqual(["People|Anna"]);
  });

  it("holds a face taken from an unnamed group out of it, for good", async () => {
    const r = rig(3);
    showEach(r, 0, r.ids);
    await r.people.scan(r.ids);
    await r.people.removeFace({ photoId: "p3", index: 0 });
    expect(r.people.view.unnamed.map((v) => v.photoIds.sort())).toEqual(expect.arrayContaining([["p1", "p2"], ["p3"]]));
    const next = new People(r.host, r.engine);
    await next.sync();
    expect(next.view.unnamed).toHaveLength(2);
  });
});

describe("setting a person aside", () => {
  it("takes an unnamed person out of the list and the grid marker, and brings them back", async () => {
    const r = rig(4);
    showEach(r, 0, ["p1", "p2"]);
    showEach(r, 1, ["p3", "p4"]);
    await r.people.scan(r.ids);
    const key = r.people.view.unnamed[0].key;
    await r.people.ignore(key);
    expect(r.people.view.unnamed).toHaveLength(1);
    expect(r.people.view.ignored).toHaveLength(1);
    expect([...r.people.view.unnamedFaces.keys()].sort()).toEqual(["p3", "p4"].filter((id) => r.people.view.unnamed[0].photoIds.includes(id)));
    await r.people.restore(r.people.view.ignored[0].key);
    expect(r.people.view.ignored).toHaveLength(0);
    expect(r.people.view.unnamed).toHaveLength(2);
  });

  it("won't set a named person aside", async () => {
    const r = rig(2);
    showEach(r, 0, r.ids);
    await r.people.scan(r.ids);
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    await r.people.ignore(named(r)[0].key);
    expect(r.people.view.ignored).toEqual([]);
  });
});

describe("the badge's count", () => {
  it("counts a photo's faces in unnamed people, and none once they are named", async () => {
    const r = rig(2);
    r.shows.set("p1", [{ look: 0 }, { look: 1 }]);
    r.shows.set("p2", [{ look: 0, variant: 1 }]);
    await r.people.scan(r.ids);
    expect(r.people.view.unnamedFaces.get("p1")).toBe(2);
    await r.people.name(r.people.view.unnamed.find((v) => v.photoIds.length === 2)?.key ?? "", "Anna");
    expect(r.people.view.unnamedFaces.get("p1")).toBe(1);
    expect(r.people.view.unnamedFaces.has("p2")).toBe(false);
  });
});

describe("changes", () => {
  it("tell the window each time the groups are made", async () => {
    const r = rig(2);
    showEach(r, 0, r.ids);
    await r.people.scan(r.ids);
    expect(r.views.length).toBeGreaterThan(0);
    expect(r.views[r.views.length - 1]).toBe(r.people.view);
  });

  it("read a table another window saved, but not their own", async () => {
    const r = rig(2);
    showEach(r, 0, r.ids);
    await r.people.scan(r.ids);
    const before = r.views.length;
    await r.people.reloadTable();
    expect(r.views.length).toBe(before);
  });
});

describe("renaming and un-naming", () => {
  async function anna() {
    const r = rig(5);
    showEach(r, 0, ["p1", "p2", "p3"]);
    showEach(r, 1, ["p4", "p5"]);
    await r.people.scan(r.ids);
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    r.calls.length = 0;
    r.groups.length = 0;
    return r;
  }

  it("renames the keyword on every photo as one undo step", async () => {
    const r = await anna();
    await r.people.name(named(r)[0].key, "Ann");
    expect(r.groups).toEqual(["rename of “Anna” to “Ann”"]);
    expect(r.calls).toEqual(["[rename of “Anna” to “Ann”]", "remove People|Anna from p1,p2,p3", "add People|Ann to p1,p2,p3"]);
    for (const id of ["p1", "p2", "p3"]) expect([...(r.keywords.get(id) ?? [])]).toEqual(["People|Ann"]);
  });

  it("takes the name off: the keyword leaves their photos and they stay together, unnamed", async () => {
    const r = await anna();
    await r.people.unname(named(r)[0].key);
    expect(r.groups).toEqual(["removal of the name “Anna”"]);
    for (const id of ["p1", "p2", "p3"]) expect([...(r.keywords.get(id) ?? [])]).toEqual([]);
    expect(named(r)).toEqual([]);
    const kept = r.people.view.unnamed.find((v) => v.photoIds.length === 3);
    expect(kept?.person).not.toBeNull();
    expect(kept?.name).toBeNull();
  });

  it("holds an un-named person's faces together across a restart, and can name them again", async () => {
    const r = await anna();
    await r.people.unname(named(r)[0].key);
    const next = new People(r.host, r.engine);
    await next.sync();
    expect(next.view.unnamed.map((v) => v.photoIds.length).sort()).toEqual([2, 3]);
    await r.people.name(r.people.view.unnamed.find((v) => v.photoIds.length === 3)?.key ?? "", "Bea");
    expect([...(r.keywords.get("p1") ?? [])]).toEqual(["People|Bea"]);
  });

  it("does nothing for a person with no name", async () => {
    const r = await anna();
    await r.people.unname(r.people.view.unnamed[0].key);
    expect(r.calls).toEqual([]);
  });
});

describe("forgetting everything", () => {
  async function scannedAndNamed() {
    const r = rig(4);
    showEach(r, 0, ["p1", "p2"]);
    showEach(r, 1, ["p3", "p4"]);
    await r.people.scan(r.ids);
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    return r;
  }

  it("deletes every photo's faces and the table, and leaves the keywords by default", async () => {
    const r = await scannedAndNamed();
    await r.people.forgetAll({ keywords: false });
    expect(r.data.size).toBe(0);
    expect(r.table()).toMatchObject({ next: 2, people: [] });
    expect(r.people.view.named).toEqual([]);
    expect(r.people.view.unnamed).toEqual([]);
    expect(r.people.isScanned("p1")).toBe(false);
    expect(r.keywords.get("p1")?.size).toBeGreaterThan(0);
  });

  it("takes the keywords it wrote off too when asked, as one undo step", async () => {
    const r = await scannedAndNamed();
    r.groups.length = 0;
    await r.people.forgetAll({ keywords: true });
    expect(r.groups).toEqual(["removal of the People keywords"]);
    for (const id of r.ids) expect([...(r.keywords.get(id) ?? [])]).toEqual([]);
    expect(r.data.size).toBe(0);
  });

  it("only removes keywords of people it named, not others a photo carries", async () => {
    const r = await scannedAndNamed();
    r.keywords.get("p1")?.add("holiday");
    await r.people.forgetAll({ keywords: true });
    expect([...(r.keywords.get("p1") ?? [])]).toEqual(["holiday"]);
  });

  it("lets photos be scanned again afterwards", async () => {
    const r = await scannedAndNamed();
    await r.people.forgetAll({ keywords: false });
    const again = await r.people.scan(r.ids);
    expect(again.scanned).toBe(4);
  });

  it("refuses while a scan runs", async () => {
    const r = rig(2);
    r.engine.hold = new Promise(() => undefined);
    void r.people.scan(r.ids);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await expect(r.people.forgetAll({ keywords: true })).rejects.toThrow(/scanning/);
  });
});
