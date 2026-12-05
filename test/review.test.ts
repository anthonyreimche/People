// The review's fixes: Forget everywhere and person numbers never reused, undo that
// puts People's records back, naming without grouping the library again, and the
// form a keyword was written in.

import { describe, expect, it, vi } from "vitest";
import { clusterFaces, UNPACED } from "../src/cluster";
import { decodePhotoFaces, encodePhotoFaces } from "../src/data/photo-faces";
import { People, type ClusterRunner } from "../src/people";
import { rig, showEach, type Rig } from "./support/people-rig";

const named = (r: Rig) => r.people.view.named;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

async function scannedAnna(options: { cluster?: ClusterRunner } = {}) {
  const r = rig(5, {}, options.cluster);
  showEach(r, 0, ["p1", "p2", "p3"]);
  showEach(r, 1, ["p4", "p5"]);
  await r.people.scan(r.ids);
  return r;
}

describe("Forget, everywhere", () => {
  it("changes the epoch and never reuses a person number", async () => {
    const r = await scannedAnna();
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    const before = r.table();
    expect(before.epoch).not.toBe("");
    await r.people.forgetAll({ keywords: false });
    const after = r.table();
    expect(after.epoch).not.toBe(before.epoch);
    expect(after.next).toBe(before.next);
    showEach(r, 0, ["p1"]);
    await r.people.scan(["p1"]);
    await r.people.name(r.people.view.unnamed[0].key, "Bob");
    expect(r.table().people[0].id).toBe(before.next);
    expect(r.table().people[0].id).not.toBe(before.people[0].id);
  });

  it("ignores and deletes face data from before it, in a project the forget didn't reach", async () => {
    const r = await scannedAnna();
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    const old = new Map(r.data);
    await r.people.forgetAll({ keywords: false });
    // Another project's photos, still holding faces that name Anna's person number.
    for (const [id, bytes] of old) r.data.set(id, bytes);
    const later = new People(r.host, r.engine);
    await later.sync();
    expect(later.isScanned("p1")).toBe(false);
    expect(r.data.size).toBe(0);
    expect(later.view.named).toEqual([]);
  });

  it("can't attach old faces to a new person who gets the old person's name or number", async () => {
    const r = await scannedAnna();
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    const old = new Map(r.data);
    await r.people.forgetAll({ keywords: false });
    showEach(r, 1, ["p1"]);
    await r.people.scan(["p1"]);
    await r.people.name(r.people.view.unnamed[0].key, "Bob");
    for (const [id, bytes] of old) if (id !== "p1") r.data.set(id, bytes);
    const later = new People(r.host, r.engine);
    await later.sync();
    expect(later.view.named.map((v) => [v.name, v.photoIds])).toEqual([["Bob", ["p1"]]]);
  });

  it("stops another window from writing deleted records back", async () => {
    const r = await scannedAnna();
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    const other = new People(r.host, r.engine);
    await other.sync();
    await r.people.forgetAll({ keywords: false });
    expect(r.data.size).toBe(0);
    // The other window still holds the faces it read, and acts on them.
    await other.name(other.view.unnamed[0].key, "Cy");
    await other.removeFace({ photoId: "p4", index: 0 });
    expect(r.data.size).toBe(0);
  });

  it("lets another window go of what it held when it sees the epoch change", async () => {
    const r = await scannedAnna();
    const other = new People(r.host, r.engine);
    await other.sync();
    expect(other.view.unnamed.length).toBeGreaterThan(0);
    await r.people.forgetAll({ keywords: false });
    await other.reloadTable();
    expect(other.view.unnamed).toEqual([]);
    expect(other.isScanned("p1")).toBe(false);
  });

  it("stamps what it scans with the epoch it was scanned under", async () => {
    const r = await scannedAnna();
    expect(decodePhotoFaces(r.data.get("p1") ?? null)?.epoch).toBe(r.table().epoch);
  });

  it("keeps the epoch it first made, so faces scanned today are read tomorrow", async () => {
    const r = await scannedAnna();
    const next = new People(r.host, r.engine);
    await next.sync();
    expect(next.isScanned("p1")).toBe(true);
  });

  it("re-encodes nothing of a stale record it meets", async () => {
    const r = await scannedAnna();
    const stale = decodePhotoFaces(r.data.get("p1") ?? null);
    expect(stale).not.toBeNull();
    if (!stale) return;
    r.data.set("p1", encodePhotoFaces({ ...stale, epoch: "old" }));
    const later = new People(r.host, r.engine);
    await later.sync();
    expect(later.isScanned("p1")).toBe(false);
    expect(r.data.has("p1")).toBe(false);
  });
});

describe("undo puts People's own records back", () => {
  it("naming: undo makes them unnamed again, redo names them", async () => {
    const r = await scannedAnna();
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    const step = r.steps.at(-1);
    expect(step?.label).toBe("naming of “Anna”");
    step?.onUndo?.();
    await vi.waitFor(() => expect(named(r)).toEqual([]));
    expect(r.table().people).toEqual([]);
    expect(r.people.view.unnamed.map((v) => v.photoIds.length).sort()).toEqual([2, 3]);
    step?.onRedo?.();
    await vi.waitFor(() => expect(named(r).map((v) => v.name)).toEqual(["Anna"]));
    expect(named(r)[0].photoIds).toHaveLength(3);
  });

  it("naming: person numbers still only go up across an undo", async () => {
    const r = await scannedAnna();
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    const used = r.table().next;
    r.steps.at(-1)?.onUndo?.();
    await vi.waitFor(() => expect(named(r)).toEqual([]));
    expect(r.table().next).toBe(used);
  });

  it("rename and removing a name", async () => {
    const r = await scannedAnna();
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    await r.people.name(named(r)[0].key, "Ann");
    r.steps.at(-1)?.onUndo?.();
    await vi.waitFor(() => expect(named(r).map((v) => v.name)).toEqual(["Anna"]));
    await r.people.unname(named(r)[0].key);
    expect(r.steps.at(-1)?.label).toBe("removal of the name “Anna”");
    r.steps.at(-1)?.onUndo?.();
    await vi.waitFor(() => expect(named(r).map((v) => v.name)).toEqual(["Anna"]));
  });

  it("merge: undo puts the two people back", async () => {
    const r = await scannedAnna();
    const [a, b] = r.people.view.unnamed;
    await r.people.merge(a.key, b.key);
    expect(r.people.view.unnamed).toHaveLength(1);
    r.steps.at(-1)?.onUndo?.();
    await vi.waitFor(() => expect(r.people.view.unnamed).toHaveLength(2));
  });

  it("taking a face out of a person is one labelled step, and undo puts it back", async () => {
    const r = await scannedAnna();
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    await r.people.removeFace({ photoId: "p2", index: 0 });
    expect(r.steps.at(-1)?.label).toBe("removal of a face from “Anna”");
    r.steps.at(-1)?.onUndo?.();
    await vi.waitFor(() => expect(named(r)[0].photoIds.sort()).toEqual(["p1", "p2", "p3"]));
  });

  it("keywording of a new face is a labelled step too, and undo unpins it", async () => {
    const r = rig(3);
    showEach(r, 0, ["p1", "p2"]);
    await r.people.scan(["p1", "p2"]);
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    showEach(r, 0, ["p3"]);
    await r.people.scan(["p3"]);
    const step = r.steps.at(-1);
    expect(step?.label).toBe("keywording of a new face as “Anna”");
    step?.onUndo?.();
    await vi.waitFor(() => expect(named(r)[0].photoIds.sort()).toEqual(["p1", "p2"]));
  });

  it("does not undo into a generation Forget has since ended", async () => {
    const r = await scannedAnna();
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    const step = r.steps.at(-1);
    await r.people.forgetAll({ keywords: false });
    step?.onUndo?.();
    await settle();
    expect(r.data.size).toBe(0);
    expect(r.table().people).toEqual([]);
  });
});

describe("naming without grouping the library again", () => {
  it("groups the loose faces once, and name, merge, set aside, un-name and taking a face out leave the groups alone", async () => {
    const calls: number[] = [];
    const cluster: ClusterRunner = (faces, threshold) => (calls.push(faces.length), clusterFaces(faces, threshold, UNPACED));
    const r = rig(6, {}, cluster);
    showEach(r, 0, ["p1", "p2"]);
    showEach(r, 1, ["p3", "p4"]);
    showEach(r, 2, ["p5", "p6"]);
    await r.people.scan(r.ids);
    const after = calls.length;
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    await r.people.merge(r.people.view.unnamed[0].key, named(r)[0].key);
    await r.people.ignore(r.people.view.unnamed[0].key);
    await r.people.unname(named(r)[0].key);
    await r.people.removeFace({ photoId: "p1", index: 0 });
    await r.people.restore(r.people.view.ignored[0].key);
    expect(calls.length).toBe(after);
  });

  it("groups again, in the worker, for a changed threshold or a table another window changed", async () => {
    const calls: number[] = [];
    const cluster: ClusterRunner = (faces, threshold) => (calls.push(faces.length), clusterFaces(faces, threshold, UNPACED));
    const r = rig(2, {}, cluster);
    showEach(r, 0, r.ids);
    await r.people.scan(r.ids);
    const after = calls.length;
    await r.people.regroup();
    expect(calls.length).toBe(after + 1);
  });

  it("keeps the other faces of a group where they were when some are named", async () => {
    const r = await scannedAnna();
    await r.people.removeFace({ photoId: "p1", index: 0 });
    expect(r.people.view.unnamed.map((v) => v.photoIds.length).sort()).toEqual([1, 2, 2]);
  });
});

describe("keywords and names that need care", () => {
  it("removes the form a keyword was written in, even after the preference changed", async () => {
    const r = await scannedAnna();
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    r.prefs.keywordForm = "plain";
    await r.people.name(named(r)[0].key, "Ann");
    expect([...(r.keywords.get("p1") ?? [])]).toEqual(["Ann"]);
    r.prefs.keywordForm = "hierarchical";
    await r.people.unname(named(r)[0].key);
    expect([...(r.keywords.get("p1") ?? [])]).toEqual([]);
  });

  it("leaves a plain keyword of the same name that someone typed", async () => {
    const r = await scannedAnna();
    r.keywords.get("p1")?.add("Anna");
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    await r.people.name(named(r)[0].key, "Ann");
    expect([...(r.keywords.get("p1") ?? [])].sort()).toEqual(["Anna", "People|Ann"]);
  });

  it("gives a name held by someone from another project the same person, not a second record", async () => {
    const r = await scannedAnna();
    r.host.saveTable({ ...r.table(), next: 8, people: [{ id: 7, name: "Anna", ignored: false, form: "hierarchical" }] });
    const later = new People(r.host, r.engine);
    await later.sync();
    await later.name(later.view.unnamed[0].key, "anna");
    expect(r.table().people.filter((p) => p.name === "Anna")).toHaveLength(1);
    expect(later.view.named.map((v) => [v.person, v.photoIds.length])).toEqual([[7, 3]]);
  });

  it("brings a set-aside person back when something is merged into them", async () => {
    const r = await scannedAnna();
    await r.people.ignore(r.people.view.unnamed[0].key);
    const aside = r.people.view.ignored[0];
    await r.people.merge(r.people.view.unnamed[0].key, aside.key);
    expect(r.people.view.ignored).toEqual([]);
    expect(r.people.view.unnamed).toHaveLength(1);
  });

  it("when merging a named person into a set-aside one, the result is named and listed", async () => {
    const r = await scannedAnna();
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    await r.people.ignore(r.people.view.unnamed[0].key);
    await r.people.merge(named(r)[0].key, r.people.view.ignored[0].key);
    expect(named(r).map((v) => v.name)).toEqual(["Anna"]);
    expect(r.people.view.ignored).toEqual([]);
  });
});

describe("keywords People wrote, remembered across Forget", () => {
  it("records, per keyword, the photos People added it to", async () => {
    const r = await scannedAnna();
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    expect(r.table().written).toEqual({ "People|Anna": ["p1", "p2", "p3"] });
    await r.people.name(named(r)[0].key, "Ann");
    expect(r.table().written).toEqual({ "People|Ann": ["p1", "p2", "p3"] });
  });

  it("does not record a photo that already had the keyword: People didn't write it there", async () => {
    const r = await scannedAnna();
    r.keywords.get("p2")?.add("People|Anna");
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    expect(r.table().written["People|Anna"]).toEqual(["p1", "p3"]);
  });

  it("drops a photo from the record when People takes the keyword off it", async () => {
    const r = await scannedAnna();
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    await r.people.removeFace({ photoId: "p2", index: 0 });
    expect(r.table().written["People|Anna"]).toEqual(["p1", "p3"]);
    await r.people.unname(named(r)[0].key);
    expect(r.table().written).toEqual({});
  });

  it("keeps the record through a Forget without the box, so a later Forget with it removes them", async () => {
    const r = await scannedAnna();
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    await r.people.forgetAll({ keywords: false });
    expect(r.table().written).toEqual({ "People|Anna": ["p1", "p2", "p3"] });
    expect([...(r.keywords.get("p1") ?? [])]).toEqual(["People|Anna"]);
    await r.people.forgetAll({ keywords: true });
    for (const id of r.ids) expect([...(r.keywords.get(id) ?? [])]).toEqual([]);
    expect(r.table().written).toEqual({});
  });

  it("removes the ones People wrote and leaves a hand-typed same name on another photo", async () => {
    const r = await scannedAnna();
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    r.keywords.get("p5")?.add("People|Anna");
    await r.people.forgetAll({ keywords: true });
    expect([...(r.keywords.get("p1") ?? [])]).toEqual([]);
    expect([...(r.keywords.get("p5") ?? [])]).toEqual(["People|Anna"]);
  });

  it("leaves a keyword typed by hand on a photo before People named it, even on the same photos", async () => {
    const r = await scannedAnna();
    r.keywords.get("p1")?.add("People|Anna");
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    await r.people.forgetAll({ keywords: true });
    expect([...(r.keywords.get("p1") ?? [])]).toEqual(["People|Anna"]);
    expect([...(r.keywords.get("p2") ?? [])]).toEqual([]);
  });

  it("keeps the record to the keyword and the photo ids, nothing else", async () => {
    const r = await scannedAnna();
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    expect(JSON.stringify(r.table().written)).toBe('{"People|Anna":["p1","p2","p3"]}');
  });

  it("writes the plain name by default, the form Hierarchical Keywording's tree reads", async () => {
    const r = rig(2, { keywordForm: "plain" });
    showEach(r, 0, r.ids);
    await r.people.scan(r.ids);
    await r.people.name(r.people.view.unnamed[0].key, "Anna");
    expect([...(r.keywords.get("p1") ?? [])]).toEqual(["Anna"]);
  });
});
