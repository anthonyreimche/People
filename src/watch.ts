// People, a Safelight extension (GPL-3.0-or-later).
// Photos that have just been imported, for scanning as they arrive when the
// preference asks. A photo imported before the extension started, or while the
// preference was off, is never queued: opening a project that has been in
// Safelight for a year must not scan all of it.

import type { CatalogPhoto } from "./safelight";

/** Whether a photo has its picture, so it can be drawn. */
export const drawable = (p: Pick<CatalogPhoto, "thumbnailUrl" | "decodeError" | "metadataPending">): boolean =>
  !!p.thumbnailUrl && !p.decodeError && !p.metadataPending;

export class ImportQueue {
  private known: Set<string>;
  private waiting = new Set<string>();

  /** `since`: photos imported before it (a time in ms) are not new. */
  constructor(
    existing: Iterable<string>,
    private readonly since: number,
  ) {
    this.known = new Set(existing);
  }

  /** Takes the catalogue as it stands; returns the new photos now ready to scan. */
  update(photos: readonly Pick<CatalogPhoto, "id" | "dateImported" | "thumbnailUrl" | "decodeError" | "metadataPending">[], watching: boolean): string[] {
    const byId = new Map(photos.map((p) => [p.id, p]));
    for (const p of photos) {
      if (this.known.has(p.id)) continue;
      this.known.add(p.id);
      if (watching && p.dateImported >= this.since) this.waiting.add(p.id);
    }
    if (!watching) this.waiting.clear();
    const ready: string[] = [];
    for (const id of this.waiting) {
      const p = byId.get(id);
      if (!p) this.waiting.delete(id);
      else if (drawable(p)) {
        ready.push(id);
        this.waiting.delete(id);
      }
    }
    return ready;
  }
}
