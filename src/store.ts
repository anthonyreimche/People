// People, a Safelight extension (GPL-3.0-or-later).
// The panel's own state, not a photo's: who is listed, what is running, which
// people the grid is filtered to.

import type { StoreApi, UseBoundStore } from "zustand";
import { EMPTY_VIEW, type PeopleView } from "./people";
import { DEFAULT_PREFS, type Prefs } from "./prefs";
import { api } from "./rt";

export interface UiState {
  view: PeopleView;
  prefs: Prefs;
  /** The photos are being read. */
  scanning: boolean;
  done: number;
  total: number;
  faces: number;
  /** 0..1 while the models download. */
  download: number | null;
  error: string | null;
  /** The rows the grid is filtered to. */
  selected: string[];
  /** The row whose faces are shown below the list. */
  focus: string | null;
  /** The row being merged into another: the next row clicked takes it. */
  mergeFrom: string | null;
  /** The unnamed row whose name field is open. */
  renaming: string | null;
  search: string;
}

const initialUi = (): UiState => ({
  view: EMPTY_VIEW,
  prefs: DEFAULT_PREFS,
  scanning: false,
  done: 0,
  total: 0,
  faces: 0,
  download: null,
  error: null,
  selected: [],
  focus: null,
  mergeFrom: null,
  renaming: null,
  search: "",
});

let made: UseBoundStore<StoreApi<UiState>> | null = null;

export function ui(): UseBoundStore<StoreApi<UiState>> {
  made ??= api.stores.create<UiState>()(initialUi);
  return made;
}

/** Forget the store (the extension stopped; the next start makes a fresh one). */
export function resetUi(): void {
  made = null;
}
