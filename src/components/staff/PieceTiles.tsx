import Link from "next/link";
import type { Translate } from "@/i18n";
import { orderedPhotos, shownPhoto, type MediaRecord } from "@/lib/media-view";

/** The columns PieceTiles needs, for a pieces select. */
export const TILE_COLS =
  "id, sku, name, status, piece_media(id, type, part, storage_path, thumb_path, sort_order, created_at, clean_path, clean_thumb_path, clean_status, use_clean)";
export type TileRow = { id: string; sku: string; name: string; status: "in_stock" | "reserved" | "sold"; piece_media: MediaRecord[] };

/** The main photo's thumbnail as customers see it (sign it with sign() from lib/catalogue). */
export function tileThumb(p: TileRow): string | null {
  const m = orderedPhotos(p.piece_media)[0];
  return m ? shownPhoto(m).thumb : null;
}

/** Small piece cards (photo, name, code) linking to each piece, for staff pages. */
export function PieceTiles({ pieces, urls, t }: { pieces: TileRow[]; urls: Map<string, string | null>; t: Translate }) {
  return (
    <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4">
      {pieces.map((p) => {
        const thumb = tileThumb(p);
        const src = thumb ? urls.get(thumb) : undefined;
        return (
          <li key={p.id}>
            <Link href={`/p/${p.id}`} className="group block">
              <span className="block aspect-square overflow-hidden bg-tile">
                {src && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={src} alt="" width={160} height={160} loading="lazy" className="size-full object-cover" />
                )}
              </span>
              <span className="mt-1.5 line-clamp-2 block text-[14px] leading-snug [overflow-wrap:anywhere] group-hover:underline">{p.name}</span>
              <span className="block text-[12px] text-muted">
                <span dir="ltr" className="num">{p.sku}</span>
                {p.status !== "in_stock" && <> · {t(`status.${p.status}`)}</>}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
