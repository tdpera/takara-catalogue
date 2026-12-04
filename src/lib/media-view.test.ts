import { describe, expect, it } from "vitest";
import { hdFrames, hdOf, orderedPhotos, shownHdDir, shownPhoto, whiteShown, type MediaRecord } from "./media-view";

const photo = (id: string, extra: Partial<MediaRecord> = {}): MediaRecord => ({
  id, type: "photo", storage_path: `s/p/photo-${id}.jpg`, thumb_path: `s/p/photo-${id}-thumb.jpg`, ...extra,
});

describe("which photo customers see", () => {
  it("shows the white version only when it's ready and staff haven't switched it off", () => {
    const ready = photo("a", { clean_status: "ok", clean_path: "s/p/photo-a-wabc123.jpg", clean_thumb_path: "s/p/photo-a-wabc123-thumb.jpg" });
    expect(whiteShown(ready)).toBe(true);
    expect(shownPhoto(ready)).toEqual({ path: "s/p/photo-a-wabc123.jpg", thumb: "s/p/photo-a-wabc123-thumb.jpg", white: true });
    expect(shownPhoto({ ...ready, use_clean: false }).white).toBe(false);
    expect(shownPhoto({ ...ready, clean_status: "pending" }).path).toBe("s/p/photo-a.jpg");
    expect(whiteShown(photo("b", { clean_status: "ok" }))).toBe(false); // no file
  });

  it("puts the main photo first, then close-ups in the order added", () => {
    const list = [
      photo("c2", { part: "back", sort_order: 2 }),
      photo("c1", { part: "clasp", sort_order: 1 }),
      photo("m", { part: "main", sort_order: 0, created_at: "2026-12-04T10:00:00Z" }),
      { ...photo("s"), type: "spin_sprite" as const },
    ];
    expect(orderedPhotos(list).map((m) => m.id)).toEqual(["m", "c1", "c2"]);
  });
});

describe("HD 360°", () => {
  it("uses the newest one, and its white folder when shown", () => {
    const old = { ...photo("h1"), type: "spin_hd" as const, frames: 72, storage_path: "s/p/hd-1/", created_at: "2026-12-01T00:00:00Z" };
    const neu = { ...old, id: "h2", storage_path: "s/p/hd-2/", created_at: "2026-12-03T00:00:00Z", clean_status: "ok" as const, clean_path: "s/p/hd-2/wabc123/" };
    expect(hdOf([old, neu])?.id).toBe("h2");
    expect(shownHdDir(neu)).toBe("s/p/hd-2/wabc123/");
    expect(hdFrames("s/p/hd-2/", 72)).toHaveLength(72);
    expect(hdFrames("s/p/hd-2/", 72)[71]).toBe("s/p/hd-2/71.jpg");
  });
});
