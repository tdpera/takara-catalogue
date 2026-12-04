/**
 * Storage layout (built on the server only):
 *   media/{shop}/{piece}/{kind}-{mediaId}[-thumb].{ext}
 *   media/{shop}/{piece}/hd-{mediaId}/{00..71}.jpg           HD 360° frames, as filmed
 *   media/{shop}/{piece}/photo-{mediaId}-w{tag}[-thumb].jpg   a photo's white-background version
 *   media/{shop}/{piece}/hd-{mediaId}/w{tag}/{00..71}.jpg     the HD 360° on white
 *   media/{shop}/{piece}/model-{mediaId}.splat                3D model (pilot)
 * Files are never overwritten: a redone white version gets a new {tag}.
 */
export type UploadKind = "photo" | "spin" | "video" | "hd";
export const VIDEO_EXTS = ["mp4", "mov", "3gp", "webm"] as const;
/** Frames in an HD 360° (3 for each of the 24 in the sprite). */
export const HD_FRAMES = 72;

export const frameName = (i: number) => `${String(i).padStart(2, "0")}.jpg`;

export function mediaPaths(shopId: string, pieceId: string, mediaId: string, kind: UploadKind, ext: string) {
  const dir = `${shopId}/${pieceId}`;
  switch (kind) {
    case "photo":
      return { main: `${dir}/photo-${mediaId}.jpg`, thumb: `${dir}/photo-${mediaId}-thumb.jpg`, mainType: "image/jpeg" };
    case "spin":
      return { main: `${dir}/spin-${mediaId}.jpg`, thumb: `${dir}/spin-${mediaId}-small.jpg`, mainType: "image/jpeg" };
    case "video": {
      if (!(VIDEO_EXTS as readonly string[]).includes(ext)) throw new Error("unsupported video type");
      return { main: `${dir}/video-${mediaId}.${ext}`, thumb: null, mainType: null };
    }
    case "hd":
      // The folder; frames are {folder}00.jpg ... {folder}71.jpg.
      return { main: `${dir}/hd-${mediaId}/`, thumb: null, mainType: "image/jpeg" };
  }
}

/** A short random tag for a white version (so a redo never overwrites a file a CDN may hold). */
export function whiteTag(): string {
  return Math.random().toString(36).slice(2, 8).padEnd(6, "0");
}

/** Where a photo's white version goes: beside the original. */
export function whitePhotoPaths(photoPath: string, tag: string) {
  const base = photoPath.replace(/\.jpg$/, "");
  return { main: `${base}-w${tag}.jpg`, thumb: `${base}-w${tag}-thumb.jpg` };
}

/** The folder for an HD 360°'s white frames: inside the 360°'s own folder. */
export function whiteHdDir(hdDir: string, tag: string) {
  return `${hdDir}w${tag}/`;
}

export function modelPath(shopId: string, pieceId: string, mediaId: string) {
  return `${shopId}/${pieceId}/model-${mediaId}.splat`;
}

export const MEDIA_TYPE: Record<UploadKind, "photo" | "spin_sprite" | "spin_video" | "spin_hd"> = {
  photo: "photo",
  spin: "spin_sprite",
  video: "spin_video",
  hd: "spin_hd",
};
