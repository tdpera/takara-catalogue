/**
 * Who looks after which pieces (per piece, or per category), "Contact Takara" (one conversation
 * per shop, unread counts both ways, a rate limit) and Takara deleting a shop.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminClient, createShop, createUser, deleteUsers, ok, type TestUser } from "./helpers";

let owner: TestUser, manager: TestUser, sales: TestUser, sales2: TestUser;
let outsider: TestUser, ownerB: TestUser, takara: TestUser, waiting: TestUser;
let shop: string, shopB: string, waitingShop: string;
let ring: string, ring2: string, bangle: string, pieceB: string;

type Err = { code?: string; message?: string } | null;
const code = (r: { error: unknown }) => (r.error as Err)?.code;

async function joinAs(shopOwner: TestUser, s: string, user: TestUser, role: "manager" | "salesperson") {
  ok(await shopOwner.db.rpc("invite_member", { p_shop: s, p_phone: user.phone, p_role: role }));
  expect(ok(await user.db.rpc("accept_invites"))).toBe(1);
}

async function addPiece(u: TestUser, s: string, name: string, category: string, extra: Record<string, unknown> = {}) {
  return u.db
    .from("pieces")
    .insert({ shop_id: s, name, category, karat: 22, gross_g: 8, making_per_g: 15, created_by: u.id, ...extra })
    .select("id")
    .single();
}

const assigned = async (piece: string) =>
  (ok(await adminClient().from("pieces").select("assigned_to").eq("id", piece).single()) as { assigned_to: string | null }).assigned_to;

const responsible = async (u: TestUser, s: string) =>
  Object.fromEntries(
    (ok(await u.db.rpc("piece_responsible", { p_shop: s })) as { piece_id: string; user_id: string }[]).map((r) => [r.piece_id, r.user_id]),
  );

type InboxRow = { shop_id: string; shop_name: string; last_body: string; last_at: string; last_from_takara: boolean; waiting: number };
const inboxRow = async (s: string) => (ok(await takara.db.rpc("admin_support_inbox")) as InboxRow[]).find((r) => r.shop_id === s);
const unread = async (u: TestUser, s: string) => ok(await u.db.rpc("support_unread", { p_shop: s })) as number | null;

beforeAll(async () => {
  [owner, manager, sales, sales2, outsider, ownerB, takara, waiting] = await Promise.all(Array.from({ length: 8 }, createUser));
  ok(await adminClient().from("platform_admins").insert({ user_id: takara.id }));
  shop = await createShop(owner, "Responsible Gold");
  shopB = await createShop(ownerB, "Other Gold");
  await joinAs(owner, shop, manager, "manager");
  await joinAs(owner, shop, sales, "salesperson");
  await joinAs(owner, shop, sales2, "salesperson");
  ring = (ok(await addPiece(owner, shop, "Ring one", "Ring")) as { id: string }).id;
  ring2 = (ok(await addPiece(owner, shop, "Ring two", "Ring")) as { id: string }).id;
  bangle = (ok(await addPiece(owner, shop, "Bangle", "Bangle")) as { id: string }).id;
  pieceB = (ok(await addPiece(ownerB, shopB, "Other ring", "Ring")) as { id: string }).id;
});

afterAll(async () => {
  await deleteUsers([owner, manager, sales, sales2, outsider, ownerB, takara, waiting]);
});

describe("who looks after a piece", () => {
  it("salespeople can't choose", async () => {
    expect(code(await sales.db.rpc("set_piece_responsible", { p_piece: ring, p_user: sales.id }))).toBe("42501");
    expect(code(await sales.db.rpc("set_section_staff", { p_shop: shop, p_category: "Ring", p_user: sales.id }))).toBe("42501");
    expect(await assigned(ring)).toBeNull();
    expect(ok(await adminClient().from("shop_sections").select("category").eq("shop_id", shop))).toEqual([]);
  });

  it("owners and managers choose someone in the shop", async () => {
    ok(await owner.db.rpc("set_piece_responsible", { p_piece: ring, p_user: sales.id }));
    ok(await manager.db.rpc("set_section_staff", { p_shop: shop, p_category: "Ring", p_user: sales2.id }));
    // Everyone in the shop can read it, like the other piece columns.
    expect(ok(await sales2.db.from("pieces").select("assigned_to").eq("id", ring).single())).toEqual({ assigned_to: sales.id });
    expect(ok(await sales.db.from("shop_sections").select("category, user_id"))).toEqual([{ category: "Ring", user_id: sales2.id }]);
    expect(ok(await ownerB.db.from("shop_sections").select("category").eq("shop_id", shop))).toEqual([]);
  });

  it("not someone outside the shop", async () => {
    const r = await owner.db.rpc("set_piece_responsible", { p_piece: ring, p_user: outsider.id });
    expect(code(r)).toBe("22023");
    expect((r.error as Err)?.message).toBe("not a member");
    expect(code(await owner.db.rpc("set_section_staff", { p_shop: shop, p_category: "Bangle", p_user: ownerB.id }))).toBe("22023");
    expect(await assigned(ring)).toBe(sales.id);
  });

  it("another shop's owner can't choose for this shop", async () => {
    expect(code(await ownerB.db.rpc("set_piece_responsible", { p_piece: ring, p_user: ownerB.id }))).toBe("42501");
    expect(code(await ownerB.db.rpc("set_section_staff", { p_shop: shop, p_category: "Ring", p_user: ownerB.id }))).toBe("42501");
    expect(code(await owner.db.rpc("set_piece_responsible", { p_piece: pieceB, p_user: owner.id }))).toBe("42501");
    expect(await assigned(ring)).toBe(sales.id);
  });

  it("can't be written directly", async () => {
    const upd = await owner.db.from("pieces").update({ assigned_to: sales2.id }).eq("id", ring);
    expect(code(upd)).toBe("42501");
    expect(await assigned(ring)).toBe(sales.id);
    expect((await owner.db.from("shop_sections").insert({ shop_id: shop, category: "Chain", user_id: sales.id })).error).not.toBeNull();
    // A new piece may name someone only when an owner or manager adds it, and only staff.
    expect(code(await addPiece(sales, shop, "Sneaky", "Chain", { assigned_to: sales.id }))).toBe("42501");
    expect(code(await addPiece(owner, shop, "Outside", "Chain", { assigned_to: outsider.id }))).toBe("22023");
    const chain = (ok(await addPiece(owner, shop, "Chain", "Chain", { assigned_to: sales.id })) as { id: string }).id;
    expect(await assigned(chain)).toBe(sales.id);
    ok(await owner.db.from("pieces").delete().eq("id", chain));
  });

  it("the category's person, unless the piece names someone", async () => {
    expect(await responsible(sales, shop)).toEqual({ [ring]: sales.id, [ring2]: sales2.id });
    ok(await owner.db.rpc("set_piece_responsible", { p_piece: ring, p_user: null }));
    expect(await responsible(owner, shop)).toEqual({ [ring]: sales2.id, [ring2]: sales2.id });
    ok(await owner.db.rpc("set_piece_responsible", { p_piece: ring, p_user: sales.id }));
    ok(await owner.db.rpc("set_section_staff", { p_shop: shop, p_category: "Bangle", p_user: sales.id }));
    expect(await responsible(owner, shop)).toEqual({ [ring]: sales.id, [ring2]: sales2.id, [bangle]: sales.id });
    // Not for other shops.
    expect(ok(await ownerB.db.rpc("piece_responsible", { p_shop: shop }))).toEqual([]);
  });

  it("removing someone from the shop clears what they looked after", async () => {
    ok(await owner.db.rpc("remove_member", { p_shop: shop, p_user: sales.id }));
    expect(await assigned(ring)).toBeNull();
    expect(ok(await adminClient().from("shop_sections").select("category, user_id").eq("shop_id", shop))).toEqual([
      { category: "Ring", user_id: sales2.id },
    ]);
    expect(await responsible(owner, shop)).toEqual({ [ring]: sales2.id, [ring2]: sales2.id });
    // The usual rules still apply: a salesperson can't remove anyone else.
    expect(code(await sales2.db.rpc("remove_member", { p_shop: shop, p_user: manager.id }))).toBe("42501");
  });

  it("nobody for a category", async () => {
    ok(await owner.db.rpc("set_section_staff", { p_shop: shop, p_category: "Ring", p_user: null }));
    expect(ok(await adminClient().from("shop_sections").select("category").eq("shop_id", shop))).toEqual([]);
    expect(await responsible(owner, shop)).toEqual({});
  });
});

describe("Contact Takara", () => {
  it("staff write to Takara; other shops can't read it", async () => {
    ok(await sales2.db.rpc("send_support_message", { p_shop: shop, p_topic: "website", p_body: "  Can you add our logo?  " }));
    const rows = ok(await owner.db.from("support_messages").select("body, topic, from_takara, author_id").eq("shop_id", shop));
    expect(rows).toEqual([{ body: "Can you add our logo?", topic: "website", from_takara: false, author_id: sales2.id }]);
    expect(ok(await ownerB.db.from("support_messages").select("id").eq("shop_id", shop))).toEqual([]);
    expect(ok(await ownerB.db.from("support_reads").select("shop_id").eq("shop_id", shop))).toEqual([]);
    expect(code(await ownerB.db.rpc("send_support_message", { p_shop: shop, p_topic: "question", p_body: "Hi" }))).toBe("42501");
    expect(code(await owner.db.rpc("send_support_message", { p_shop: shop, p_topic: "gossip", p_body: "Hi" }))).toBe("22023");
    expect(code(await owner.db.rpc("send_support_message", { p_shop: shop, p_topic: "other", p_body: "   " }))).toBe("22023");
    expect((await owner.db.from("support_messages").insert({ shop_id: shop, body: "direct" })).error).not.toBeNull();
  });

  it("Takara sees it waiting, in the inbox and in Needs attention", async () => {
    expect(await inboxRow(shop)).toMatchObject({
      shop_name: "Responsible Gold", last_body: "Can you add our logo?", last_from_takara: false, waiting: 1,
    });
    const detail = ok(await takara.db.rpc("admin_shop", { p_shop: shop })) as { health: { messages_waiting: number } };
    expect(detail.health.messages_waiting).toBe(1);
    expect(code(await owner.db.rpc("admin_support_inbox"))).toBe("42501");
    expect(await unread(owner, shop)).toBe(0);
  });

  it("only Takara can answer", async () => {
    expect(code(await owner.db.rpc("takara_reply", { p_shop: shop, p_body: "Fake answer" }))).toBe("42501");
    ok(await takara.db.rpc("takara_reply", { p_shop: shop, p_body: "Done, have a look." }));
    const rows = ok(await takara.db.from("support_messages").select("body, from_takara, topic, author_id").eq("shop_id", shop).order("created_at"));
    expect(rows).toEqual([
      { body: "Can you add our logo?", from_takara: false, topic: "website", author_id: sales2.id },
      { body: "Done, have a look.", from_takara: true, topic: null, author_id: takara.id },
    ]);
    expect(await inboxRow(shop)).toMatchObject({ last_body: "Done, have a look.", last_from_takara: true, waiting: 0 });
  });

  it("unread counts both ways", async () => {
    expect(await unread(owner, shop)).toBe(1);
    expect(await unread(sales2, shop)).toBe(1);
    expect(await unread(ownerB, shop)).toBeNull();
    ok(await owner.db.rpc("mark_support_read", { p_shop: shop }));
    expect(await unread(sales2, shop)).toBe(0);

    ok(await sales2.db.rpc("send_support_message", { p_shop: shop, p_topic: "problem", p_body: "The logo is blurry" }));
    ok(await sales2.db.rpc("send_support_message", { p_shop: shop, p_topic: "problem", p_body: "On the phone only" }));
    expect((await inboxRow(shop))?.waiting).toBe(2);
    ok(await takara.db.rpc("mark_support_read", { p_shop: shop, p_as_takara: true }));
    expect((await inboxRow(shop))?.waiting).toBe(0);
    expect(await unread(owner, shop)).toBe(0);
    expect(code(await outsider.db.rpc("mark_support_read", { p_shop: shop }))).toBe("42501");
    expect(code(await owner.db.rpc("mark_support_read", { p_shop: shop, p_as_takara: true }))).toBe("42501");
  });

  it("Takara sees who wrote each message", async () => {
    const { data } = await takara.db.from("profiles").select("user_id").eq("user_id", sales2.id);
    expect(data?.length).toBe(1);
    const { data: hidden } = await ownerB.db.from("profiles").select("user_id").eq("user_id", sales2.id);
    expect(hidden?.length).toBe(0);
  });

  it("a shop waiting for approval can still write", async () => {
    waitingShop = ok(await waiting.db.rpc("create_shop", { p_name: "Waiting Souq" })) as string;
    expect((ok(await adminClient().from("shops").select("status").eq("id", waitingShop).single()) as { status: string }).status).toBe("pending");
    ok(await waiting.db.rpc("send_support_message", { p_shop: waitingShop, p_topic: "question", p_body: "When will we be approved?" }));
    expect(ok(await waiting.db.from("support_messages").select("body").eq("shop_id", waitingShop))).toEqual([{ body: "When will we be approved?" }]);
    expect(await inboxRow(waitingShop)).toMatchObject({ shop_name: "Waiting Souq", waiting: 1 });
    ok(await takara.db.rpc("takara_reply", { p_shop: waitingShop, p_body: "Today!" }));
    expect(await unread(waiting, waitingShop)).toBe(1);
  });

  it("30 messages an hour per shop", async () => {
    const admin = adminClient();
    ok(await admin.from("support_messages").insert(Array.from({ length: 30 }, (_, i) => ({ shop_id: shopB, author_id: ownerB.id, topic: "other", body: `Message ${i}` }))));
    const r = await ownerB.db.rpc("send_support_message", { p_shop: shopB, p_topic: "other", p_body: "One more" });
    expect(code(r)).toBe("P0001");
    expect((r.error as Err)?.message).toBe("support_rate");
    // Takara's answers don't count, and older messages drop out of the hour.
    ok(await takara.db.rpc("takara_reply", { p_shop: shopB, p_body: "We're here" }));
    ok(await admin.from("support_messages").update({ created_at: new Date(Date.now() - 2 * 3600_000).toISOString() }).eq("shop_id", shopB).eq("from_takara", false));
    ok(await ownerB.db.rpc("send_support_message", { p_shop: shopB, p_topic: "other", p_body: "One more" }));
  });
});

describe("Takara deletes a shop", () => {
  beforeAll(async () => {
    // Something in every corner of shop B: rates, a client and a share, a website, a section.
    ok(await ownerB.db.from("gold_rates").insert({ shop_id: shopB, karat: 22, aed_per_g: 437.5, set_by: ownerB.id }));
    const client = (ok(await ownerB.db.from("clients").insert({ shop_id: shopB, salesperson_id: ownerB.id, name: "Mrs Rao" }).select("id").single()) as { id: string }).id;
    ok(await ownerB.db.from("shares").insert({ shop_id: shopB, salesperson_id: ownerB.id, client_id: client, piece_ids: [pieceB] }));
    ok(await ownerB.db.from("shop_sites").insert({ shop_id: shopB, slug: "del-" + Math.random().toString(36).slice(2, 8) }));
    ok(await ownerB.db.rpc("set_section_staff", { p_shop: shopB, p_category: "Ring", p_user: ownerB.id }));
  });

  it("only Takara", async () => {
    expect(code(await ownerB.db.rpc("admin_delete_shop", { p_shop: shopB, p_confirm_name: "Other Gold" }))).toBe("42501");
    expect(ok(await adminClient().from("shops").select("id").eq("id", shopB))).toHaveLength(1);
  });

  it("the name must match exactly", async () => {
    for (const name of ["other gold", "Other", "", null]) {
      const r = await takara.db.rpc("admin_delete_shop", { p_shop: shopB, p_confirm_name: name });
      expect(code(r)).toBe("22023");
      expect((r.error as Err)?.message).toBe("name_mismatch");
    }
    expect(ok(await adminClient().from("shops").select("id").eq("id", shopB))).toHaveLength(1);
  });

  it("removes the shop and everything in it", async () => {
    ok(await takara.db.rpc("admin_delete_shop", { p_shop: shopB, p_confirm_name: "  Other Gold " }));
    const admin = adminClient();
    for (const table of ["pieces", "shop_members", "gold_rates", "clients", "shares", "shop_sites", "shop_sections", "support_messages", "support_reads", "events"]) {
      expect(ok(await admin.from(table).select("shop_id").eq("shop_id", shopB)), table).toEqual([]);
    }
    expect(ok(await admin.from("shops").select("id").eq("id", shopB))).toEqual([]);
    expect(ok(await admin.from("pieces").select("id").eq("id", pieceB))).toEqual([]);
    expect((await inboxRow(shopB))).toBeUndefined();
    // Other shops are untouched.
    expect(ok(await admin.from("pieces").select("id").eq("shop_id", shop))).toHaveLength(3);
  });
});
