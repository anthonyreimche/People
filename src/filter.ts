// People, a Safelight extension (GPL-3.0-or-later).
// The Library grid's filter by person. A named person is found by their keyword,
// so photos keyworded by hand count too; a group not yet named, by the photos
// it was seen in.

import type { CatalogPhoto, GridFilterContribution } from "./safelight";

export const FILTER_ID = "people.person";

export interface PersonFilter {
  keywords: readonly string[];
  photoIds: ReadonlySet<string>;
}

export function gridFilter(filter: PersonFilter, onClear: () => void): GridFilterContribution {
  const active = filter.keywords.length > 0 || filter.photoIds.size > 0;
  return {
    id: FILTER_ID,
    test: (photo: CatalogPhoto) =>
      !active || filter.photoIds.has(photo.id) || filter.keywords.some((k) => photo.keywords.includes(k)),
    reads: active && filter.keywords.length ? ["keywords"] : [],
    onClear,
  };
}
