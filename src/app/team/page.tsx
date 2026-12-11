import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { requireShop, type Role } from "@/lib/session";
import { formatPhone } from "@/lib/phone";
import { loadStaff, responsibleCounts } from "@/lib/staff";
import { getT } from "@/i18n/server";
import { AppHeader } from "@/components/AppHeader";
import { card } from "@/components/ui";
import { IconChevron } from "@/components/icons";
import { SignOutButton } from "@/components/SignOutButton";
import { InviteForm, MemberActions, NameForm, PendingInvite } from "./TeamForms";
import { Avatar } from "@/components/Avatar";

export const metadata: Metadata = { title: "Team" };

type InviteRow = { id: string; phone: string; role: Role; created_at: string };

export default async function TeamPage() {
  const { supabase, user, memberships, current } = await requireShop();
  const { t } = await getT();
  const myRole = current.role;
  const isOwner = myRole === "owner";
  const isAdmin = myRole !== "salesperson";

  // Everyone in the shop (owners first), with the sections and how many pieces each looks after.
  const sorted = await loadStaff(supabase, current.shop_id);
  const counts = await responsibleCounts(supabase, current.shop_id, sorted);
  const byId = new Map(sorted.map((m) => [m.userId, { display_name: m.displayName, phone: m.phone }]));

  const { data: invites } = isAdmin
    ? await supabase.from("shop_invites").select("id, phone, role, created_at").eq("shop_id", current.shop_id).is("accepted_at", null).order("created_at").returns<InviteRow[]>()
    : { data: [] as InviteRow[] };

  const h = await headers();
  const appUrl = process.env.NEXT_PUBLIC_SITE_URL ?? `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
  const me = byId.get(user.id);
  const invitableRoles: Role[] = isOwner ? ["salesperson", "manager", "owner"] : ["salesperson"];

  return (
    <>
      <AppHeader memberships={memberships} current={current} />
      <main id="main" className="mx-auto max-w-3xl space-y-6 px-4 py-6">
        <h1 className="font-display text-[2rem] leading-tight">{t("team.title")}</h1>

        <section className={card}>
          <NameForm initial={me?.display_name ?? ""} />
        </section>

        <section className={card} aria-labelledby="members-h">
          <h2 id="members-h" className="eyebrow">{t("team.members")}</h2>
          <ul className="mt-2 divide-y divide-line">
            {sorted.map((m) => {
              const p = byId.get(m.userId);
              const name = p?.display_name || t("team.noName");
              const self = m.userId === user.id;
              const canRemove = self || isOwner || (isAdmin && m.role === "salesperson");
              const count = counts.get(m.userId) ?? 0;
              return (
                <li key={m.userId} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3.5">
                  <Link href={`/team/${m.userId}`} className="group me-auto flex min-h-11 min-w-0 flex-1 items-center gap-3">
                    <Avatar name={p?.display_name} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium group-hover:underline">
                        {name} {self && <span className="text-muted">({t("team.you")})</span>}
                      </span>
                      <span className="block text-sm text-muted">
                        {p?.phone && <span dir="ltr" className="num">{formatPhone(p.phone)}</span>}
                        {p?.phone && " · "}
                        {t(`roles.${m.role}`)}
                      </span>
                      <span className="block text-sm text-muted">
                        {count === 1 ? t("staff.responsibleOne") : t("staff.responsibleCount", { count })}
                      </span>
                      {m.sections.length > 0 && (
                        <span className="mt-1.5 flex flex-wrap gap-1.5">
                          <span className="sr-only">{t("staff.sections")}:</span>
                          {m.sections.map((c) => (
                            <span key={c} className="rounded-[2px] border border-gold-line/60 bg-gold-soft px-2 py-0.5 text-[12px] text-ink">{t(`categories.${c}`)}</span>
                          ))}
                        </span>
                      )}
                    </span>
                    <IconChevron size={16} className="text-muted" />
                  </Link>
                  <MemberActions
                    userId={m.userId}
                    name={name}
                    shopName={current.shop.name}
                    role={m.role}
                    self={self}
                    canChangeRole={isOwner}
                    canRemove={canRemove}
                  />
                </li>
              );
            })}
          </ul>
        </section>

        {isAdmin && (
          <section className={card} aria-labelledby="invite-h">
            <h2 id="invite-h" className="font-display text-xl">{t("team.invite")}</h2>
            <InviteForm roles={invitableRoles} />
            {(invites ?? []).length > 0 && (
              <>
                <h3 className="mt-6 font-semibold">{t("team.pending")}</h3>
                <ul className="mt-2 divide-y divide-line">
                  {(invites ?? []).map((i) => (
                    <PendingInvite
                      key={i.id}
                      id={i.id}
                      phone={i.phone}
                      display={formatPhone(i.phone)}
                      role={i.role}
                      canCancel={isOwner || i.role === "salesperson"}
                      message={t("team.inviteMessage", { shop: current.shop.name, url: appUrl + "/login" })}
                    />
                  ))}
                </ul>
              </>
            )}
          </section>
        )}

        <SignOutButton userId={user.id} />
      </main>
    </>
  );
}
