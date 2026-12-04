import "server-only";
/**
 * Reads for the catalogue grid and the piece page. Everything goes through the user's own
 * Supabase session, so RLS decides what's visible; prices are worked out here from the shop's
 * current rates, so every page shows today's price.
 */
import { supabaseServer } from "./supabase/server";
import { getShopPricing } from "./shop-data";
import { priceOf, type Karat } from "./pricing";
import { formatAED } from "./format";
import type { Filters, Status } from "./catalogue-filters";
import type { Category, Descriptions } from "./ai/shared";
import { hdFrames, hdOf, orderedPhotos, shownHdDir, shownPhoto, whiteShown, type MediaRecord } from "./media-view";

/** Signed image URLs last 6 hours. The service worker caches the files by path, so a new
 * signature doesn't mean a new download (see public/sw.js). */
const URL_TTL_S = 6 * 3600;

type MediaRow = MediaRecord & { frames: number | null; cols: number | null; bytes?: number | null };
const MEDIA_COLS = "id, type, part, storage_path, thumb_path, frames, cols, cell_px, sort_order, created_at, clean_path, clean_thumb_path, clean_status, clean_frames, use_clean";
type PieceRow = {
  id: string;
  sku: string;
  name: string;
  category: Category;
  karat: Karat;
  gross_g: number;
  stone_g: number;
  making_per_g: number;
  making_flat: number | null;
  extras_aed: number;
  status: Status;
  on_website: boolean;
  sold_via: "walk_in" | "website" | "tray" | "whatsapp_link" | "returning_client" | null;
  descriptions: Descriptions;
  created_by: string | null;
  created_at: string;
  piece_media: MediaRow[];
};

export type Spin = { src: string; frames: number; cols: number };
export type Card = {
  id: string;
  sku: string;
  name: string;
  category: Category;
  karat: Karat;
  gross_g: number;
  status: Status;
  onWebsite: boolean;
  price: string | null;
  photo: string | null;
  spin: Spin | null;
};

export async function sign(paths: (string | null | undefined)[]) {
  const list = [...new Set(paths.filter((p): p is string => !!p))];
  if (list.length === 0) return new Map<string, string>();
  const supabase = await supabaseServer();
  const { data, error } = await supabase.storage.from("media").createSignedUrls(list, URL_TTL_S);
  if (error) throw error;
  return new Map((data ?? []).filter((d) => d.signedUrl && d.path).map((d) => [d.path!, d.signedUrl]));
}

/** The main photo as customers see it (white when ready), for cards. */
const photoOf = (m: MediaRow[]) => {
  const p = orderedPhotos(m)[0];
  return p ? { ...p, ...{ thumb_path: shownPhoto(p).thumb } } : undefined;
};
const spinOf = (m: MediaRow[]) => m.find((x) => x.type === "spin_sprite" && x.frames && x.cols);

export async function listCards(shopId: string, f: Filters): Promise<{ cards: Card[]; total: number }> {
  const supabase = await supabaseServer();
  let query = supabase
    .from("pieces")
    .select(
      `id, sku, name, category, karat, gross_g, stone_g, making_per_g, making_flat, extras_aed, status, on_website, piece_media(${MEDIA_COLS})`,
      { count: "exact" },
    )
    .eq("shop_id", shopId);
  if (f.q) query = query.or(`name.ilike."*${f.q}*",sku.ilike."*${f.q}*"`);
  if (f.category) query = query.eq("category", f.category);
  if (f.karat) query = query.eq("karat", f.karat);
  if (f.status) query = query.eq("status", f.status);
  const { data, count, error } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(f.n)
    .returns<PieceRow[]>();
  if (error) throw error;
  const rows = data ?? [];

  const [{ rates, vatEnabled }, urls] = await Promise.all([
    getShopPricing(shopId),
    sign(rows.flatMap((p) => [photoOf(p.piece_media)?.thumb_path, spinOf(p.piece_media)?.thumb_path])),
  ]);
  const cards = rows.map((p): Card => {
    const pr = priceOf(p, rates, vatEnabled);
    const photo = photoOf(p.piece_media);
    const spin = spinOf(p.piece_media);
    const spinSrc = spin?.thumb_path ? urls.get(spin.thumb_path) : undefined;
    return {
      id: p.id,
      sku: p.sku,
      name: p.name,
      category: p.category,
      karat: p.karat,
      gross_g: p.gross_g,
      status: p.status,
      onWebsite: p.on_website,
      price: pr.ok ? formatAED(pr.price.totalWhole) : null,
      photo: (photo?.thumb_path && urls.get(photo.thumb_path)) || null,
      spin: spin && spinSrc ? { src: spinSrc, frames: spin.frames!, cols: spin.cols! } : null,
    };
  });
  return { cards, total: count ?? cards.length };
}

/** One photo on the piece page. `full`/`thumb` are what customers see; `original` is set when that's the white version. */
export type PiecePhoto = {
  id: string;
  part: string;
  full: string;
  thumb: string | null;
  original: { full: string; thumb: string | null } | null;
  clean: { status: string; useClean: boolean };
};
export type PieceHd = { id: string; frames: number; urls: string[]; white: boolean; status: string; done: number; useClean: boolean };
export type PieceModel = { id: string; url: string | null; job: ModelJob | null; showCustomers: boolean };
export type ModelJob = { status: "running" | "ok" | "failed"; service?: string; started_at?: string; finished_at?: string; error?: string; seconds?: number; cost_usd?: number };

export type PieceDetail = Omit<PieceRow, "piece_media"> & {
  shop_id: string;
  /** The main photo as taken (the edit page shows it). */
  photo: { full: string; thumb: string | null; path: string } | null;
  photos: PiecePhoto[];
  spin: Spin | null;
  hd: PieceHd | null;
  model: PieceModel | null;
  hasVideo: boolean;
  /** The stored turntable video (to remake the 360° in HD). */
  video: { url: string; path: string } | null;
};

/** One piece for the detail and edit pages, or null if it doesn't exist or isn't visible. */
export async function getPiece(id: string): Promise<PieceDetail | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = await supabaseServer();
  const { data, error } = await supabase
    .from("pieces")
    .select(
      `id, sku, name, category, karat, gross_g, stone_g, making_per_g, making_flat, extras_aed, status, on_website, sold_via, descriptions, created_by, created_at, shop_id, piece_media(${MEDIA_COLS}, bytes, job, show_customers)`,
    )
    .eq("id", id)
    .maybeSingle<PieceRow & { shop_id: string }>();
  if (error) throw error;
  if (!data) return null;
  const media = data.piece_media;
  const photos = orderedPhotos(media);
  const spin = spinOf(media);
  const hd = hdOf(media);
  const hdPaths = hd ? hdFrames(shownHdDir(hd), hd.frames!) : [];
  const model = media.filter((m) => m.type === "model_3d").sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0];
  const video = media.find((m) => m.type === "spin_video");
  const urls = await sign([
    ...photos.flatMap((p) => [p.storage_path, p.thumb_path, whiteShown(p) ? p.clean_path : null, whiteShown(p) ? p.clean_thumb_path : null]),
    spin?.storage_path,
    ...hdPaths,
    model?.job?.status === "ok" ? model.storage_path : null,
    video?.storage_path,
  ]);
  const { piece_media, ...rest } = data;
  void piece_media;
  const main = photos[0];
  return {
    ...rest,
    photo: main && urls.get(main.storage_path) ? { full: urls.get(main.storage_path)!, thumb: (main.thumb_path && urls.get(main.thumb_path)) || null, path: main.storage_path } : null,
    photos: photos.flatMap((p): PiecePhoto[] => {
      const orig = urls.get(p.storage_path);
      if (!orig) return [];
      const origThumb = (p.thumb_path && urls.get(p.thumb_path)) || null;
      const white = whiteShown(p) ? urls.get(p.clean_path!) : undefined;
      const clean = { status: p.clean_status ?? "none", useClean: p.use_clean !== false };
      return [
        white
          ? { id: p.id, part: p.part ?? "main", full: white, thumb: (p.clean_thumb_path && urls.get(p.clean_thumb_path)) || origThumb, original: { full: orig, thumb: origThumb }, clean }
          : { id: p.id, part: p.part ?? "main", full: orig, thumb: origThumb, original: null, clean },
      ];
    }),
    spin: spin && urls.get(spin.storage_path) ? { src: urls.get(spin.storage_path)!, frames: spin.frames!, cols: spin.cols! } : null,
    hd:
      hd && hdPaths.every((p) => urls.has(p))
        ? { id: hd.id, frames: hd.frames!, urls: hdPaths.map((p) => urls.get(p)!), white: whiteShown(hd), status: hd.clean_status ?? "none", done: hd.clean_frames ?? 0, useClean: hd.use_clean !== false }
        : null,
    model: model
      ? { id: model.id, url: model.job?.status === "ok" ? urls.get(model.storage_path) ?? null : null, job: (model.job as ModelJob | null) ?? null, showCustomers: !!model.show_customers }
      : null,
    hasVideo: !!video,
    video: video && urls.get(video.storage_path) ? { url: urls.get(video.storage_path)!, path: video.storage_path } : null,
  };
}
