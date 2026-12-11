import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireShop } from "@/lib/session";
import { getPiece } from "@/lib/catalogue";
import { getShopPricing } from "@/lib/shop-data";
import { getT } from "@/i18n/server";
import { AppHeader } from "@/components/AppHeader";
import { btnLink } from "@/components/ui";
import { IconBack } from "@/components/icons";
import { EditForm, type EditStaff } from "./EditForm";
import { EditMedia } from "./EditMedia";
import { loadStaff, sectionOwners, staffName } from "@/lib/staff";

export const metadata: Metadata = { title: "Edit piece" };

const str = (v: number | null | undefined) => (v === null || v === undefined || Number(v) === 0 ? "" : String(v));

export default async function EditPiecePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user, memberships, current } = await requireShop();
  const { t } = await getT();
  const piece = await getPiece(id);
  if (!piece) notFound();
  const role = memberships.find((m) => m.shop_id === piece.shop_id)?.role;
  const isAdmin = role === "owner" || role === "manager";
  const canEdit = isAdmin || piece.created_by === user.id;
  const [{ rates, vatEnabled }, staff, { data: assigned }] = await Promise.all([
    getShopPricing(piece.shop_id),
    isAdmin ? loadStaff(supabase, piece.shop_id) : Promise.resolve(null),
    isAdmin
      ? supabase.from("pieces").select("assigned_to").eq("id", piece.id).maybeSingle<{ assigned_to: string | null }>()
      : Promise.resolve({ data: null }),
  ]);
  // Owners and managers choose who looks after the piece (saved through its own database function).
  const nameOf = (id: string) => staffName(staff?.find((m) => m.userId === id), t) + (id === user.id ? ` (${t("team.you")})` : "");
  const editStaff: EditStaff | undefined = staff
    ? {
        assignedTo: assigned?.assigned_to && staff.some((m) => m.userId === assigned.assigned_to) ? assigned.assigned_to : null,
        options: staff.map((m) => ({ id: m.userId, name: nameOf(m.userId) })),
        sections: Object.fromEntries([...sectionOwners(staff)].map(([c, uid]) => [c, nameOf(uid)])),
      }
    : undefined;

  return (
    <>
      <AppHeader memberships={memberships} current={current} />
      <main id="main" className="mx-auto max-w-3xl px-4 pt-3 pb-32">
        <Link href={`/p/${piece.id}`} className={btnLink}>
          <IconBack size={18} /> {piece.name}
        </Link>
        <h1 className="mt-2 mb-4 font-display text-[2rem] leading-tight">
          {t("edit.title", { sku: piece.sku })}
        </h1>
        {canEdit ? (
          <>
          <EditForm
            shopId={piece.shop_id}
            canDelete={isAdmin}
            staff={editStaff}
            rates={rates}
            vatEnabled={vatEnabled}
            photoUrl={piece.photo?.full ?? null}
            initial={{
              id: piece.id,
              sku: piece.sku,
              name: piece.name,
              category: piece.category,
              karat: piece.karat,
              gross_g: String(piece.gross_g),
              stone_g: str(piece.stone_g),
              making_per_g: str(piece.making_per_g),
              making_flat: piece.making_flat === null ? "" : String(piece.making_flat),
              extras_aed: str(piece.extras_aed),
              descriptions: piece.descriptions ?? {},
            }}
          />
          <div className="mt-6">
            <EditMedia
              pieceId={piece.id}
              shopId={piece.shop_id}
              userId={user.id}
              sku={piece.sku}
              fields={{ name: piece.name, category: piece.category, karat: piece.karat, gross_g: String(piece.gross_g), stone_g: "", making_per_g: "", making_flat: "", extras_aed: "" }}
              closeUps={piece.photos.filter((p) => p.part !== "main").map((p) => ({ id: p.id, part: p.part, thumb: p.original?.thumb ?? p.thumb }))}
              photoCount={piece.photos.length}
              videoUrl={piece.video?.url ?? null}
              hasHd={!!piece.hd}
            />
          </div>
          </>
        ) : (
          <p role="alert" className="rounded-xl border border-warn bg-warn-soft p-3">{t("edit.notAllowed")}</p>
        )}
      </main>
    </>
  );
}
