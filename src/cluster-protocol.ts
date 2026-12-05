// People, a Safelight extension (GPL-3.0-or-later).
// Messages between the window and the grouping worker.

export interface ClusterRequest {
  id: number;
  /** The faces' descriptions, one after another. */
  embeddings: Float32Array;
  /** Numbers in one description. */
  size: number;
  threshold: number;
}

export type ClusterReply = { id: number; assignment: Int32Array; groups: number } | { id: number; error: string };
