// The saved list of named, merged and set-aside people.

import { describe, expect, it } from "vitest";
import { EMPTY_TABLE, addPerson, findByName, parseTable, removePerson, updatePerson } from "../src/table";

describe("parseTable", () => {
  it("reads what it was given back", () => {
    const made = addPerson(addPerson(EMPTY_TABLE, { name: "Anna", ignored: false }).table, { name: null, ignored: true });
    expect(parseTable(JSON.parse(JSON.stringify(made.table)))).toEqual(made.table);
  });

  it("is empty for anything that isn't a table", () => {
    for (const raw of [null, undefined, 3, "x", [], { people: "no" }]) expect(parseTable(raw)).toEqual({ next: 1, epoch: "", written: {}, people: [] });
  });

  it("drops records without a usable id, and an empty name is none", () => {
    const t = parseTable({ next: 1, people: [{ id: 0, name: "Zero" }, { id: "2" }, null, { id: 4, name: "  " }, { id: 5, name: "Bo", ignored: true }] });
    expect(t.people).toEqual([
      { id: 4, name: null, ignored: false },
      { id: 5, name: "Bo", ignored: true },
    ]);
  });

  it("keeps the epoch and the form a keyword was written in", () => {
    const t = parseTable({ next: 3, epoch: "e1", people: [{ id: 2, name: "A", form: "plain" }, { id: 1, name: "B", form: "nope" }] });
    expect(t.epoch).toBe("e1");
    expect(t.people.map((p) => p.form)).toEqual(["plain", undefined]);
  });

  it("reads the record of written keywords, dropping what isn't ids, and an old list", () => {
    expect(parseTable({ written: { "People|A": ["p1", "p1", 3, ""], empty: [], bad: "x" } }).written).toEqual({ "People|A": ["p1"] });
    expect(parseTable({ written: ["old"] }).written).toEqual({});
  });

  it("never hands out an id that is already in use", () => {
    expect(parseTable({ next: 2, people: [{ id: 9, name: "A" }] }).next).toBe(10);
  });
});

describe("table changes", () => {
  it("adds, updates, removes and finds by name regardless of case", () => {
    const a = addPerson(EMPTY_TABLE, { name: "Anna", ignored: false });
    const b = addPerson(a.table, { name: null, ignored: false });
    expect([a.id, b.id]).toEqual([1, 2]);
    expect(findByName(b.table, " anna ")?.id).toBe(1);
    expect(findByName(b.table, "Bo")).toBeUndefined();
    expect(updatePerson(b.table, 2, { name: "Bo" }).people[1].name).toBe("Bo");
    expect(removePerson(b.table, 1).people.map((p) => p.id)).toEqual([2]);
    expect(b.table.next).toBe(3);
  });
});
