/**
 * Close-ups, white backgrounds and the 3D pilot: the white-background queue stays inside each
 * shop and each piece's folder, Takara-wide settings are Takara's alone, and 3D models are for
 * pilot shops' owners and managers, shown to customers only once ready and switched on.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminClient, createShop, createUser, deleteUsers, ok, type TestUser } from "./helpers";

let ownerA: TestUser, salesA: TestUser, ownerB: TestUser, takara: TestUser;
let shopA: string, piece: string;

const media = async (id: string) =>
  ok(await adminClient().from("piece_media").select("*").eq("id", id).single()) as Record<string, unknown>;

async function addPhoto(part = "main") {
  const id = randomUUID();
  ok(await ownerA.db.from("piece_media").insert({
    id, piece_id: piece, shop_id: shopA, type: "photo", part,
    storage_path: `${shopA}/${piece}/photo-${id}.jpg`, thumb_path: `${shopA}/${piece}/photo-${id}-thumb.jpg`, created_by: ownerA.id,
  }));
  return id;
}

beforeAll(async () => {
  [ownerA, salesA, ownerB, takara] = await Promise.all(Array.from({ length: 4 }, createUser));
  ok(await adminClient().from("platform_admins").insert({ user_id: takara.id }));
  shopA = await createShop(ownerA, "Clasp Jewellers");
  await createShop(ownerB, "Other Gold"); // ownerB is a member of another shop only
  ok(await ownerA.db.rpc("invite_member", { p_shop: shopA, p_phone: salesA.phone, p_role: "salesperson" }));
  expect(ok(await salesA.db.rpc("accept_invites"))).toBe(1);
  piece = (ok(await ownerA.db.from("pieces").insert({ shop_id: shopA, name: "Rope chain", category: "Chain", karat: 22, gross_g: 12.5, created_by: ownerA.id }).select("id").single()) as { id: string }).id;
});

afterAll(async () => {
  await adminClient().from("takara_settings").update({ white_provider: null, model3d_service: "vid2scene" }).eq("id", true);
  await deleteUsers([ownerA, salesA, ownerB, takara]);
});

describe("close-ups", () => {
  it("photos default to the main one, the original shown, nothing on white yet", async () => {
    const m = await media(await addPhoto());
    expect(m).toMatchObject({ part: "main", clean_status: "none", use_clean: true, show_customers: false });
  });
  it("only photos can be close-ups", async () => {
    const id = randomUUID();
    const r = await ownerA.db.from("piece_media").insert({
      id, piece_id: piece, shop_id: shopA, type: "spin_sprite", part: "clasp", storage_path: `${shopA}/${piece}/spin-${id}.jpg`,
      frames: 24, cols: 6, cell_px: 360, created_by: ownerA.id,
    });
    expect(r.error).not.toBeNull();
  });
  it("another shop can't add a close-up to this piece", async () => {
    const id = randomUUID();
    const r = await ownerB.db.from("piece_media").insert({
      id, piece_id: piece, shop_id: shopA, type: "photo", part: "clasp", storage_path: `${shopA}/${piece}/photo-${id}.jpg`, created_by: ownerB.id,
    });
    expect(r.error).not.toBeNull();
  });
});

describe("Takara-wide settings", () => {
  it("everyone signed in can read which service is in use; only Takara can change it", async () => {
    expect(ok(await salesA.db.from("takara_settings").select("white_provider, model3d_service").single())).toMatchObject({ model3d_service: "vid2scene" });
    expect((await ownerA.db.rpc("admin_set_settings", { p_white_provider: "photoroom" })).error).not.toBeNull();
    await ownerA.db.from("takara_settings").update({ white_provider: "photoroom" } as never).eq("id", true);
    expect((ok(await adminClient().from("takara_settings").select("white_provider").single()) as { white_provider: string | null }).white_provider).toBeNull();
    ok(await takara.db.rpc("admin_set_settings", { p_white_provider: "birefnet", p_model3d_service: "kiri" }));
    expect(ok(await salesA.db.from("takara_settings").select("white_provider, model3d_service").single())).toEqual({ white_provider: "birefnet", model3d_service: "kiri" });
    expect((await takara.db.rpc("admin_set_settings", { p_white_provider: "magic" })).error).not.toBeNull();
  });
});

describe("the white-background queue", () => {
  let photo: string;
  beforeAll(async () => {
    photo = await addPhoto("clasp");
    ok(await ownerA.db.rpc("request_clean", { p_media: photo }));
  });

  it("a staff member of the shop takes the next job; another shop can't", async () => {
    expect((await ownerB.db.rpc("claim_clean", { p_shop: shopA })).error).not.toBeNull();
    expect(await ownerB.db.rpc("clean_pending", { p_shop: shopA }).then((r) => r.data)).toBeNull();
    expect(ok(await salesA.db.rpc("clean_pending", { p_shop: shopA }))).toBeGreaterThanOrEqual(1);
    let job = null as { id: string; part: string; path: string } | null;
    for (let i = 0; i < 5 && job?.id !== photo; i++) job = ok(await salesA.db.rpc("claim_clean", { p_shop: shopA })) as typeof job;
    expect(job).toMatchObject({ id: photo, part: "clasp", path: `${shopA}/${piece}/photo-${photo}.jpg` });
    expect((await media(photo)).clean_status).toBe("working");
  });

  it("the white version must be stored in the piece's own folder", async () => {
    const outside = await salesA.db.rpc("save_clean", { p_media: photo, p_status: "ok", p_path: `${shopA}/other/x.jpg`, p_thumb: `${shopA}/other/x-thumb.jpg`, p_frames: null, p_provider: "birefnet" });
    expect(outside.error).not.toBeNull();
    const sneaky = await salesA.db.rpc("save_clean", { p_media: photo, p_status: "ok", p_path: `${shopA}/${piece}/../x.jpg`, p_thumb: `${shopA}/${piece}/t.jpg`, p_frames: null, p_provider: "birefnet" });
    expect(sneaky.error).not.toBeNull();
    const other = await ownerB.db.rpc("save_clean", { p_media: photo, p_status: "ok", p_path: `${shopA}/${piece}/w.jpg`, p_thumb: `${shopA}/${piece}/w-thumb.jpg`, p_frames: null, p_provider: "birefnet" });
    expect(other.error).not.toBeNull();
  });

  it("once saved, customers see it on white, unless staff switch it back", async () => {
    ok(await salesA.db.rpc("save_clean", { p_media: photo, p_status: "ok", p_path: `${shopA}/${piece}/photo-${photo}-wabc123.jpg`, p_thumb: `${shopA}/${piece}/photo-${photo}-wabc123-thumb.jpg`, p_frames: null, p_provider: "birefnet" }));
    expect(await media(photo)).toMatchObject({ clean_status: "ok", clean_provider: "birefnet", use_clean: true });
    ok(await ownerA.db.rpc("set_use_clean", { p_media: photo, p_use: false }));
    expect((await media(photo)).use_clean).toBe(false);
    expect((await ownerB.db.rpc("set_use_clean", { p_media: photo, p_use: true })).error).not.toBeNull();
    expect((await media(photo)).use_clean).toBe(false);
  });

  it("older photos can be queued all at once by owners and managers only", async () => {
    await addPhoto("back");
    expect((await salesA.db.rpc("request_clean_all", { p_shop: shopA })).error).not.toBeNull();
    expect((await ownerB.db.rpc("request_clean_all", { p_shop: shopA })).error).not.toBeNull();
    expect(ok(await ownerA.db.rpc("request_clean_all", { p_shop: shopA }))).toBeGreaterThanOrEqual(1);
  });
});

describe("service limits and costs", () => {
  it("white backgrounds are logged with their cost", async () => {
    const id = ok(await salesA.db.rpc("claim_ai_request", { p_shop: shopA, p_piece: piece, p_kind: "white" })) as string;
    ok(await salesA.db.rpc("finish_ai_request", { p_id: id, p_status: "ok", p_model: "birefnet", p_input_tokens: null, p_output_tokens: null, p_duration_ms: 900, p_result: { images: 1 }, p_cost_usd: 0.0005 }));
    const row = ok(await adminClient().from("ai_requests").select("kind, cost_usd").eq("id", id).single());
    expect(row).toEqual({ kind: "white", cost_usd: 0.0005 });
  });
  it("3D models are only for pilot shops, and only their owners and managers", async () => {
    expect((await ownerA.db.rpc("claim_ai_request", { p_shop: shopA, p_piece: piece, p_kind: "model3d" })).error).not.toBeNull();
    expect((await ownerA.db.rpc("admin_set_model3d_pilot", { p_shop: shopA, p_on: true })).error).not.toBeNull();
    ok(await takara.db.rpc("admin_set_model3d_pilot", { p_shop: shopA, p_on: true }));
    expect((await salesA.db.rpc("claim_ai_request", { p_shop: shopA, p_piece: piece, p_kind: "model3d" })).error).not.toBeNull();
    expect(ok(await ownerA.db.rpc("claim_ai_request", { p_shop: shopA, p_piece: piece, p_kind: "model3d" }))).toBeTruthy();
    const detail = ok(await takara.db.rpc("admin_shop", { p_shop: shopA })) as { model3d_pilot: boolean; activity: { kind: string }[] };
    expect(detail.model3d_pilot).toBe(true);
    expect(detail.activity.some((a) => a.kind === "model3d_pilot")).toBe(true);
  });
});

describe("3D models", () => {
  let model: string;
  beforeAll(async () => {
    model = randomUUID();
    ok(await ownerA.db.from("piece_media").insert({
      id: model, piece_id: piece, shop_id: shopA, type: "model_3d", storage_path: `${shopA}/${piece}/model-${model}.splat`,
      job: { status: "running", service: "vid2scene", id: "abc" }, created_by: ownerA.id,
    }));
  });

  it("can't be shown to customers before it's ready", async () => {
    expect((await ownerA.db.rpc("set_model_public", { p_media: model, p_on: true })).error).not.toBeNull();
  });
  it("job progress is saved by the shop's owners and managers only, with a known status", async () => {
    expect((await salesA.db.rpc("save_model_job", { p_media: model, p_job: { status: "ok" } })).error).not.toBeNull();
    expect((await ownerA.db.rpc("save_model_job", { p_media: model, p_job: { status: "done" } })).error).not.toBeNull();
    ok(await ownerA.db.rpc("save_model_job", { p_media: model, p_job: { status: "ok", service: "vid2scene", splats: 1000 }, p_bytes: 32000 }));
    expect(await media(model)).toMatchObject({ bytes: 32000, show_customers: false });
  });
  it("is shown to customers once the shop switches it on", async () => {
    expect((await ownerB.db.rpc("set_model_public", { p_media: model, p_on: true })).error).not.toBeNull();
    ok(await ownerA.db.rpc("set_model_public", { p_media: model, p_on: true }));
    expect((await media(model)).show_customers).toBe(true);
  });
});
