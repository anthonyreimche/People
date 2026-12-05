// People, a Safelight extension (GPL-3.0-or-later).
// The grid marker for a photo with faces that have no name yet. Off unless the
// person turns it on in Preferences.

import { React, api } from "./rt";
import type { ThumbnailBadgeProps } from "./safelight";
import { ui } from "./store";

export function UnnamedBadge({ photo }: ThumbnailBadgeProps) {
  const on = ui()((s) => s.prefs.badge);
  const count = ui()((s) => s.view.unnamedFaces.get(photo.id) ?? 0);
  if (!on || count === 0) return null;
  return <api.components.ThumbnailBadge title={`${count === 1 ? "A face" : `${count} faces`} without a name`}>{`☺ ${count}`}</api.components.ThumbnailBadge>;
}
