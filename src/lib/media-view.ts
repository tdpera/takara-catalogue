/**
 * How a piece's stored files turn into what people see (pure, unit tested).
 * Customers see a photo's white version once it's ready, unless staff switched it off; the
 * original (with the scale) is always kept for staff.
 */
import { frameName } from "./media-paths";

export type MediaRecord = {
  id: string;
  type: "photo" | "spin_sprite" | "spin_video" | "spin_hd" | "model_3d";
  part?: string | null;
  storage_path: string;
  thumb_path: string | null;
  frames?: number | null;
  cols?: number | null;
  cell_px?: number | null;
  sort_order?: number | null;
  created_at?: string | null;
  clean_path?: string | null;
  clean_thumb_path?: string | null;
  clean_status?: "none" | "pending" | "working" | "ok" | "failed" | null;
  clean_frames?: number | null;
  use_clean?: boolean | null;
  job?: { status?: string } | null;
  show_customers?: boolean | null;
};

/** Is the white version ready and switched on? */
export const whiteShown = (m: MediaRecord) => m.clean_status === "ok" && m.use_clean !== false && !!m.clean_path;

/** The main photo first, then close-ups in the order they were added. */
export function orderedPhotos<T extends MediaRecord>(media: T[]): T[] {
  return media
    .filter((m) => m.type === "photo")
    .sort(
      (a, b) =>
        Number((a.part ?? "main") !== "main") - Number((b.part ?? "main") !== "main") ||
        (a.sort_order ?? 0) - (b.sort_order ?? 0) ||
        String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")),
    );
}

/** The paths customers see for a photo. */
export function shownPhoto(m: MediaRecord): { path: string; thumb: string | null; white: boolean } {
  return whiteShown(m)
    ? { path: m.clean_path!, thumb: m.clean_thumb_path ?? m.thumb_path, white: true }
    : { path: m.storage_path, thumb: m.thumb_path, white: false };
}

/** The newest HD 360°, if any. */
export const hdOf = <T extends MediaRecord>(media: T[]) =>
  media.filter((m) => m.type === "spin_hd" && m.frames).sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")))[0];

/** The frame files of an HD 360° folder (the white folder when shown). */
export function hdFrames(dir: string, frames: number): string[] {
  return Array.from({ length: frames }, (_, i) => dir + frameName(i));
}

/** The folder customers see for an HD 360°. */
export const shownHdDir = (m: MediaRecord) => (whiteShown(m) ? m.clean_path! : m.storage_path);
