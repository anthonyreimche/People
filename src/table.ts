// People, a Safelight extension (GPL-3.0-or-later).
// The people the person has named, merged or set aside, kept in the
// extension's settings. A face belongs to one of them through its `person`
// number; a face with none is grouped by looks alone each time, and costs
// nothing to keep.

export type KeywordForm = "hierarchical" | "plain";

export interface PersonRecord {
  id: number;
  /** Null while the person is only a group the person has kept together. */
  name: string | null;
  ignored: boolean;
  /** The form their keyword was written in (the preference at the time), so a
   *  later change of preference doesn't leave it behind. */
  form?: KeywordForm;
}

export interface PeopleTable {
  /** The next person number to give: only ever goes up, even through Forget, so
   *  a number never means two people. */
  next: number;
  /** Names this generation of face data. A record kept with a photo carries it;
   *  Forget makes a new one, and older records are ignored and deleted wherever
   *  they turn up. Empty until the first save. */
  epoch: string;
  /** The keywords People added, by keyword, to which photos: only where the photo
   *  did not have it already, and dropped where People takes it off again. A
   *  Forget that removes People's keywords removes exactly these, so a keyword
   *  typed by hand is never touched, and it still can once the people are gone. */
  written: Record<string, string[]>;
  people: PersonRecord[];
}

export const EMPTY_TABLE: PeopleTable = { next: 1, epoch: "", written: {}, people: [] };

export const newEpoch = (): string => crypto.randomUUID();

export const TABLE_KEY = "people";

/** The table as it was saved; anything that isn't one is an empty table. */
export function parseTable(raw: unknown): PeopleTable {
  if (typeof raw !== "object" || raw === null) return { ...EMPTY_TABLE, people: [] };
  const { next, people, epoch, written } = raw as { next?: unknown; people?: unknown; epoch?: unknown; written?: unknown };
  const records: PersonRecord[] = [];
  if (Array.isArray(people)) {
    for (const p of people as unknown[]) {
      if (typeof p !== "object" || p === null) continue;
      const { id, name, ignored, form } = p as { id?: unknown; name?: unknown; ignored?: unknown; form?: unknown };
      if (typeof id !== "number" || !Number.isInteger(id) || id < 1) continue;
      records.push({
        id,
        name: typeof name === "string" && name.trim() ? name : null,
        ignored: ignored === true,
        ...(form === "plain" || form === "hierarchical" ? { form } : {}),
      });
    }
  }
  const top = records.reduce((m, r) => Math.max(m, r.id), 0);
  return {
    next: typeof next === "number" && next > top ? Math.floor(next) : top + 1, epoch: typeof epoch === "string" ? epoch : "",
    written: parseWritten(written),
    people: records,
  };
}

export function addPerson(table: PeopleTable, fields: { name: string | null; ignored: boolean; form?: KeywordForm }): { table: PeopleTable; id: number } {
  const id = table.next;
  return { id, table: { ...table, next: id + 1, people: [...table.people, { id, ...fields }] } };
}

export function updatePerson(table: PeopleTable, id: number, patch: Partial<Omit<PersonRecord, "id">>): PeopleTable {
  return { ...table, people: table.people.map((p) => (p.id === id ? { ...p, ...patch } : p)) };
}

export function removePerson(table: PeopleTable, id: number): PeopleTable {
  return { ...table, people: table.people.filter((p) => p.id !== id) };
}

export function findByName(table: PeopleTable, name: string): PersonRecord | undefined {
  const wanted = name.trim().toLowerCase();
  return table.people.find((p) => p.name !== null && p.name.toLowerCase() === wanted);
}

function parseWritten(raw: unknown): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return out;
  for (const [keyword, ids] of Object.entries(raw as Record<string, unknown>)) {
    if (!keyword || !Array.isArray(ids)) continue;
    const kept = [...new Set((ids as unknown[]).filter((id): id is string => typeof id === "string" && id.length > 0))];
    if (kept.length) out[keyword] = kept;
  }
  return out;
}
