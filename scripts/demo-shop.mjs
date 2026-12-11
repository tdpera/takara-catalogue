// The demo shop, built the same way by the seed script (pnpm seed) and by the app's
// "Load the demo shop" button for the demo account (src/lib/demo.ts): 10 sample pieces with
// rendered photos (scripts/demo-photos: white versions, close-ups, 360° and HD frames), a team of
// 4 with their sections, today's rates, two clients with Digital trays and their answers, a website
// with a few showcase pieces, website visits, trays and a sale. It's called "Demo Store", and its
// public pages say "Sample shop by Takara" (DECISIONS §29).
// Running it again replaces the previous demo shop of the same owner and its files.
import { randomUUID } from "node:crypto";
import { demoAsset, demoManifest } from "./demo-photos/assets.mjs";

export const DEMO_SHOP_NAME = "Demo Store";
// Names the demo shop was given by default before. A rebuild replaces these with DEMO_SHOP_NAME,
// but keeps a name typed in for a pitch ("Shop name for this pitch").
export const LEGACY_DEMO_NAMES = ["Al Noor Jewellers (demo)"];

/** The name a rebuilt demo shop takes, given the current one's (or none). */
export function demoNameFor(oldName) {
  const name = (oldName ?? "").trim();
  return name && !LEGACY_DEMO_NAMES.includes(name) ? name : DEMO_SHOP_NAME;
}

// ------------------------------------------------------------------ demo content

// Board rate for 24K, and 22/21/18K derived with the app's ratios (src/lib/rates.ts).
export const RATE24 = 472.5;
const ratio = { 22: 0.9257, 21: 0.8877, 18: 0.7612 };
export const RATES = {
  24: RATE24.toFixed(2),
  22: (RATE24 * ratio[22]).toFixed(2),
  21: (RATE24 * ratio[21]).toFixed(2),
  18: (RATE24 * ratio[18]).toFixed(2),
  14: "276.40",
};

// Weights, making charges and extras in the range seen in Dubai souk shops.
export const PIECES = [
  {
    art: "bangle", spin: true, name: "Twisted rope kada", category: "Bangle", karat: 22, gross_g: "32.450", making_per_g: "18",
    d: {
      en: "A bold kada with a twisted rope pattern and a high-polish finish. A classic choice for weddings and festive days.",
      ar: "سوار عريض بنقشة الحبل المجدول ولمسة نهائية لامعة. اختيار كلاسيكي للأعراس والمناسبات.",
      hi: "मरोड़ी रस्सी के डिज़ाइन वाला दमदार कड़ा, चमकदार पॉलिश के साथ। शादी और त्योहारों के लिए क्लासिक पसंद।",
      ml: "പിരിച്ച കയർ ഡിസൈനും തിളങ്ങുന്ന പോളിഷുമുള്ള ഗംഭീരമായ കട. വിവാഹങ്ങൾക്കും ആഘോഷങ്ങൾക്കും ക്ലാസിക് തിരഞ്ഞെടുപ്പ്.",
    },
  },
  {
    art: "ring", spin: true, name: "Solitaire cocktail ring", category: "Ring", karat: 21, gross_g: "6.820", stone_g: "0.400", making_per_g: "25", extras_aed: "150",
    d: {
      en: "A slim polished band holding a single clear stone in a raised four-prong setting. Elegant for evenings and gifts.",
      ar: "خاتم بحلقة نحيفة لامعة يحمل حجرًا شفافًا واحدًا مرفوعًا على أربعة مخالب. أنيق للسهرات وللإهداء.",
      hi: "पतली चमकदार अंगूठी, जिसमें चार पंजों पर उठा हुआ एक साफ़ नग जड़ा है। शाम के मौक़ों और तोहफ़े के लिए सुंदर।",
      ml: "നാല് നഖങ്ങളിൽ ഉയർത്തി പതിപ്പിച്ച ഒറ്റ തെളിഞ്ഞ കല്ലുള്ള നേർത്ത തിളങ്ങുന്ന മോതിരം. വൈകുന്നേര ചടങ്ങുകൾക്കും സമ്മാനത്തിനും മനോഹരം.",
    },
  },
  {
    art: "chain", name: "Box link chain", category: "Chain", karat: 22, gross_g: "18.300", making_per_g: "12",
    d: {
      en: "A sturdy box link chain with a smooth, bright finish. Easy to wear every day, on its own or with a pendant.",
      ar: "سلسلة متينة بحلقات مربعة ولمسة ناعمة لامعة. سهلة اللبس يوميًا، وحدها أو مع تعليقة.",
      hi: "चिकनी चमक वाली मज़बूत बॉक्स लिंक चेन। रोज़ पहनने में आसान, अकेले या पेंडेंट के साथ।",
      ml: "മിനുസമുള്ള തിളക്കമുള്ള ബലമുള്ള ബോക്സ് ലിങ്ക് ചെയിൻ. ദിവസവും അണിയാൻ എളുപ്പം, ഒറ്റയ്ക്കോ പെൻഡന്റിനൊപ്പമോ.",
    },
  },
  {
    art: "necklace", name: "Temple bead necklace", category: "Necklace", karat: 22, gross_g: "58.900", making_per_g: "22", status: "reserved",
    d: {
      en: "Graduated gold beads leading to a domed centrepiece, in a warm antique-style finish. Made for weddings and family celebrations.",
      ar: "خرزات ذهبية متدرجة تنتهي بقطعة وسطى مقببة، بلمسة عتيقة دافئة. مصممة للأعراس والاحتفالات العائلية.",
      hi: "धीरे-धीरे बड़े होते सोने के मनके और बीच में गुंबदनुमा लॉकेट, गर्म एंटीक फ़िनिश में। शादी और पारिवारिक जश्न के लिए।",
      ml: "ക്രമമായി വലുതാകുന്ന സ്വർണ്ണ മുത്തുകളും നടുവിൽ താഴികക്കുട ലോക്കറ്റും, ചൂടുള്ള ആന്റിക് ഫിനിഷിൽ. വിവാഹങ്ങൾക്കും കുടുംബ ആഘോഷങ്ങൾക്കും.",
    },
  },
  {
    art: "earrings", name: "Floral jhumka earrings", category: "Earrings", karat: 18, gross_g: "9.150", stone_g: "0.300", making_per_g: "30", extras_aed: "220",
    d: {
      en: "Bell-shaped jhumkas with a red stone at the centre and a fringe of tiny gold beads. Lovely with festive outfits.",
      ar: "أقراط جُمكا على شكل جرس بحجر أحمر في الوسط وأطراف من خرز ذهبي صغير. جميلة مع أزياء المناسبات.",
      hi: "घंटी के आकार के झुमके, बीच में लाल नग और किनारे पर सोने के छोटे मनकों की झालर। त्योहारी कपड़ों के साथ ख़ूबसूरत।",
      ml: "നടുവിൽ ചുവന്ന കല്ലും ചെറിയ സ്വർണ്ണ മുത്തുകളുടെ തൊങ്ങലുമുള്ള മണിയുടെ ആകൃതിയിലുള്ള ജിമിക്കി. ആഘോഷ വസ്ത്രങ്ങൾക്കൊപ്പം മനോഹരം.",
    },
  },
  {
    art: "pendant", name: "Oval calligraphy pendant", category: "Pendant", karat: 21, gross_g: "4.600", making_per_g: "0", making_flat: "250",
    d: {
      en: "An open oval pendant with a polished frame and a delicate inner ring. A thoughtful gift that suits daily wear.",
      ar: "تعليقة بيضاوية مفرغة بإطار لامع وحلقة داخلية رقيقة. هدية مميزة تناسب الاستخدام اليومي.",
      hi: "चमकदार फ़्रेम और नाज़ुक भीतरी छल्ले वाला खुला अंडाकार पेंडेंट। रोज़ पहनने लायक एक प्यारा तोहफ़ा।",
      ml: "തിളങ്ങുന്ന ഫ്രെയിമും നേർത്ത അകവളയവുമുള്ള തുറന്ന ഓവൽ പെൻഡന്റ്. ദിവസവും അണിയാൻ പറ്റിയ നല്ലൊരു സമ്മാനം.",
    },
  },
  {
    art: "bracelet", name: "Italian link bracelet", category: "Bracelet", karat: 18, gross_g: "12.750", making_per_g: "20",
    d: {
      en: "Light, flexible oval links with a bright polish. A modern piece for the office or the weekend.",
      ar: "حلقات بيضاوية خفيفة ومرنة بلمعة ساطعة. قطعة عصرية للعمل أو لعطلة نهاية الأسبوع.",
      hi: "हल्की, लचीली अंडाकार कड़ियाँ, तेज़ चमक के साथ। ऑफ़िस या वीकेंड के लिए आधुनिक पीस।",
      ml: "തിളക്കമുള്ള ഭാരം കുറഞ്ഞ, വഴങ്ങുന്ന ഓവൽ കണ്ണികൾ. ഓഫീസിനും വാരാന്ത്യത്തിനും ആധുനിക പീസ്.",
    },
  },
  {
    art: "set", name: "Bridal necklace set", category: "Set", karat: 22, gross_g: "96.400", stone_g: "2.100", making_per_g: "28", extras_aed: "1200",
    d: {
      en: "A rich necklace of graduated beads with a red-stone centrepiece and matching drop earrings. Made for the bride's big day.",
      ar: "عقد فاخر من خرز متدرج بقطعة وسطى بحجر أحمر مع أقراط متدلية متناسقة. مصمم ليوم العروس الكبير.",
      hi: "धीरे-धीरे बड़े होते मनकों का भव्य हार, बीच में लाल नग, साथ में मेल खाते लटकन वाले झुमके। दुल्हन के ख़ास दिन के लिए।",
      ml: "ക്രമമായി വലുതാകുന്ന മുത്തുകളുടെ സമൃദ്ധമായ മാലയും നടുവിൽ ചുവന്ന കല്ലും, ഒപ്പം ചേരുന്ന തൂങ്ങുന്ന കമ്മലുകളും. വധുവിന്റെ വലിയ ദിവസത്തിനായി.",
    },
  },
  {
    art: "baby-bangle", name: "Pure gold baby bangle", category: "Bangle", karat: 24, gross_g: "7.200", making_per_g: "10",
    d: {
      en: "A small, smooth bangle in pure gold with softly rounded edges. A traditional gift for a newborn.",
      ar: "سوار صغير ناعم من الذهب الخالص بحواف مستديرة. هدية تقليدية للمولود الجديد.",
      hi: "शुद्ध सोने का छोटा, चिकना कंगन, मुलायम गोल किनारों के साथ। नवजात के लिए पारंपरिक तोहफ़ा।",
      ml: "മൃദുവായ ഉരുണ്ട അരികുകളുള്ള, ശുദ്ധ സ്വർണ്ണത്തിലുള്ള ചെറിയ മിനുസമുള്ള വള. നവജാത ശിശുവിന് പരമ്പരാഗത സമ്മാനം.",
    },
  },
  {
    art: "signet", name: "Men's signet ring", category: "Ring", karat: 22, gross_g: "11.300", making_per_g: "15", status: "sold",
    d: {
      en: "A solid signet ring with a domed top and a satin-smooth band. A confident everyday piece for men.",
      ar: "خاتم رجالي متين بوجه مقبب وحلقة ناعمة. قطعة واثقة للاستخدام اليومي.",
      hi: "गुंबदनुमा ऊपरी हिस्से और चिकने छल्ले वाली ठोस सिग्नेट अंगूठी। पुरुषों के लिए रोज़ का दमदार पीस।",
      ml: "താഴികക്കുട മുകൾഭാഗവും മിനുസമുള്ള വളയവുമുള്ള ഉറച്ച സിഗ്നറ്റ് മോതിരം. പുരുഷന്മാർക്ക് ദിവസേനയുള്ള ആത്മവിശ്വാസമുള്ള പീസ്.",
    },
  },
];

// Pieces on the website's showcase (the rest is seen only in trays the shop sends).
const SHOWCASE = ["bangle", "ring", "earrings", "bracelet", "set"];

const TRAY_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const trayCode = () => Array.from({ length: 6 }, () => TRAY_ALPHABET[Math.floor(Math.random() * TRAY_ALPHABET.length)]).join("");
const ago = (h) => new Date(Date.now() - h * 3600 * 1000).toISOString();

/** Same maths as src/lib/pricing.ts, for the demo sale's recorded value. */
function demoPrice(p, vat = true) {
  const net = Number(p.gross_g) - Number(p.stone_g ?? 0);
  const making = p.making_flat != null ? Number(p.making_flat) : net * Number(p.making_per_g);
  const base = net * Number(RATES[p.karat]) + making + Number(p.extras_aed ?? 0);
  return Math.round(base * (vat ? 1.05 : 1));
}

function must(res, what) {
  if (res.error) throw new Error(`Failed to ${what}: ${res.error.message}`);
  return res.data;
}

/** Removes every file under the shop's folders (photos, spins, HD frames, white versions, logo). */
export async function removeShopFiles(db, shopId) {
  for (const bucket of ["media", "branding"]) {
    const files = [];
    const walk = async (dir) => {
      const { data, error } = await db.storage.from(bucket).list(dir, { limit: 1000 });
      if (error) return; // a bucket that doesn't exist or holds nothing for this shop
      for (const e of data ?? []) {
        if (e.id == null) await walk(`${dir}/${e.name}`); // a folder
        else files.push(`${dir}/${e.name}`);
      }
    };
    await walk(shopId);
    for (let i = 0; i < files.length; i += 500) must(await db.storage.from(bucket).remove(files.slice(i, i + 500)), "remove shop files");
  }
}

/** Deletes the owner's earlier demo shops, whatever they were called (and their pictures). */
export async function removeDemoShops(db, ownerId) {
  const old = must(await db.from("shops").select("id").eq("is_demo", true).eq("created_by", ownerId), "find old demo shop");
  for (const s of old) {
    await removeShopFiles(db, s.id);
    must(await db.from("shops").delete().eq("id", s.id), "remove old demo shop");
  }
}

/** Deletes earlier shops with this name and owner (and their pictures). */
export async function removeOldShop(db, name, ownerId) {
  const old = must(await db.from("shops").select("id").eq("name", name).eq("created_by", ownerId), "find old demo shop");
  for (const s of old) {
    await removeShopFiles(db, s.id);
    must(await db.from("shops").delete().eq("id", s.id), "remove old demo shop");
  }
}

/** Adds pieces with drawn pictures; returns their ids in order. `ageH` is the gap between "added" times. */
export async function addPieces(db, shopId, list, { owner, sales = null, staffFor = null, ageH = 31, log = () => {} }) {
  const out = [];
  const upload = async (path, bytes) => must(await db.storage.from("media").upload(path, bytes, { contentType: "image/jpeg", upsert: true }), `upload ${path}`);
  for (const [i, p] of list.entries()) {
    const id = randomUUID();
    // Spread "added" times out, newest last in the list (so newest first in the catalogue).
    const createdAt = new Date(Date.now() - (list.length - i) * ageH * 3600 * 1000).toISOString();
    const by = staffFor?.(p, i) ?? (i % 3 === 2 && sales ? sales : owner);
    must(
      await db.from("pieces").insert({
        id, shop_id: shopId, name: p.name, category: p.category, karat: p.karat, gross_g: p.gross_g, stone_g: p.stone_g ?? "0",
        making_per_g: p.making_per_g, making_flat: p.making_flat ?? null, extras_aed: p.extras_aed ?? "0",
        descriptions: p.d, status: p.status ?? "in_stock", created_by: by, created_at: createdAt,
      }),
      `add ${p.name}`,
    );
    const dir = `${shopId}/${id}`;
    const media = [];
    // Rendered photos (scripts/demo-photos): the studio shot as the original, with its white
    // version already made, then the close-ups, then the 360° (sprite and HD frames, on white).
    const filesOf = demoManifest().files.filter((f) => f.kind === p.art);
    const file = (role) => filesOf.find((f) => f.role === role);
    const photo = async (role, part, sort) => {
      const mid = randomUUID();
      const pre = role === "main" ? "" : `${role}-`;
      const paths = {
        main: `${dir}/photo-${mid}.jpg`, thumb: `${dir}/photo-${mid}-thumb.jpg`,
        white: `${dir}/photo-${mid}-wdemo.jpg`, whiteThumb: `${dir}/photo-${mid}-wdemo-thumb.jpg`,
      };
      const main = demoAsset(file(role).path);
      await Promise.all([
        upload(paths.main, main),
        upload(paths.thumb, demoAsset(file(role === "main" ? "thumb" : `${pre}thumb`).path)),
        upload(paths.white, demoAsset(file(role === "main" ? "white" : `${pre}white`).path)),
        upload(paths.whiteThumb, demoAsset(file(role === "main" ? "white-thumb" : `${pre}white-thumb`).path)),
      ]);
      media.push({
        id: mid, piece_id: id, shop_id: shopId, type: "photo", part, storage_path: paths.main, thumb_path: paths.thumb, bytes: main.length,
        clean_path: paths.white, clean_thumb_path: paths.whiteThumb, clean_status: "ok", sort_order: sort, created_by: by, created_at: createdAt,
      });
    };
    await photo("main", "main", 0);
    let sort = 2;
    for (const f of filesOf.filter((f) => /^closeup:[a-z]+$/.test(f.role))) await photo(f.role, f.role.slice(8), sort++);
    const sprite = file("sprite");
    if (p.spin && sprite) {
      const spinId = randomUUID();
      const bytes = demoAsset(sprite.path);
      await Promise.all([upload(`${dir}/spin-${spinId}.jpg`, bytes), upload(`${dir}/spin-${spinId}-small.jpg`, demoAsset(file("sprite-small").path))]);
      media.push({ id: spinId, piece_id: id, shop_id: shopId, type: "spin_sprite", part: "main", storage_path: `${dir}/spin-${spinId}.jpg`, thumb_path: `${dir}/spin-${spinId}-small.jpg`, bytes: bytes.length, frames: sprite.frames, cols: sprite.columns, cell_px: sprite.cell_px, sort_order: 1, created_by: by, created_at: createdAt });
      const hd = filesOf.filter((f) => f.role === "hd").sort((a, b) => a.frame - b.frame);
      if (hd.length) {
        const hdId = randomUUID();
        const folder = `${dir}/hd-${hdId}/`;
        let total = 0;
        for (let i = 0; i < hd.length; i += 12) {
          await Promise.all(hd.slice(i, i + 12).map((f) => {
            const b = demoAsset(f.path);
            total += b.length;
            return upload(`${folder}${String(f.frame).padStart(2, "0")}.jpg`, b);
          }));
        }
        media.push({ id: hdId, piece_id: id, shop_id: shopId, type: "spin_hd", part: "main", storage_path: folder, thumb_path: null, bytes: total, frames: hd.length, cell_px: hd[0].cell_px, sort_order: 1, created_by: by, created_at: createdAt });
      }
    }
    must(await db.from("piece_media").insert(media, { defaultToNull: false }), `add pictures for ${p.name}`);
    must(await db.from("events").insert({ shop_id: shopId, user_id: by, name: "piece_added", props: { piece_id: id, has_spin: !!p.spin }, created_at: createdAt }), "log piece");
    out.push(id);
    log(`  ${String(i + 1).padStart(2)}. ${p.karat}K ${p.name}${p.spin ? " (with 360° spin)" : ""}`);
  }
  return out;
}

/**
 * The demo shop's team: sample staff accounts with an email address that can never receive mail
 * (.invalid), so nobody can sign in as them. Made once and reused on every rebuild. Each looks
 * after a few sections of the catalogue, and photographed those pieces.
 */
export const DEMO_STAFF = [
  { key: "priya", name: "Priya Nair", role: "manager", sections: ["Set", "Necklace"] },
  { key: "ahmed", name: "Ahmed Rahman", role: "salesperson", sections: ["Chain", "Bracelet"] },
  { key: "yusuf", name: "Yusuf Haddad", role: "salesperson", sections: ["Ring", "Bangle"] },
  { key: "sana", name: "Sana Qureshi", role: "salesperson", sections: ["Earrings", "Pendant"] },
];

async function demoStaffIds(db) {
  const ids = {};
  let existing = null;
  for (const s of DEMO_STAFF) {
    const email = `${s.key}@demo.takara.invalid`;
    const made = await db.auth.admin.createUser({ email, email_confirm: true, user_metadata: { demo_staff: true } });
    let id = made.data?.user?.id;
    if (!id) {
      if (!existing) {
        existing = [];
        for (let page = 1; page < 50; page++) {
          const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
          if (error) throw new Error(`Failed to find demo staff: ${error.message}`);
          existing.push(...data.users);
          if (data.users.length < 1000) break;
        }
      }
      id = existing.find((u) => u.email === email)?.id;
      if (!id) throw new Error(`Failed to add demo staff ${s.name}: ${made.error?.message ?? "unknown"}`);
    }
    must(await db.from("profiles").update({ display_name: s.name }).eq("user_id", id), "name demo staff");
    ids[s.key] = id;
  }
  return ids;
}

/**
 * Builds the demo shop for `ownerId` (and an optional salesperson). Returns its id, the website
 * address, the Digital tray's link token and the tray codes.
 */
export async function loadDemoShop(db, { ownerId, ownerPhone, salesId = null, name = DEMO_SHOP_NAME, log = () => {} }) {
  await removeDemoShops(db, ownerId);
  const shop = must(
    // The example shop is always open: it never waits for Takara's approval.
    await db.from("shops").insert({ name, sku_prefix: "DS", default_making_per_g: 18, vat_enabled: true, created_by: ownerId, status: "active", is_demo: true, status_changed_at: new Date().toISOString() }).select("id").single(),
    "create shop",
  );
  must(await db.from("shop_members").insert({ shop_id: shop.id, user_id: ownerId, role: "owner" }), "add owner");
  if (salesId) must(await db.from("shop_members").insert({ shop_id: shop.id, user_id: salesId, role: "salesperson" }), "add salesperson");
  const staff = await demoStaffIds(db);
  must(await db.from("shop_members").insert(DEMO_STAFF.map((s) => ({ shop_id: shop.id, user_id: staff[s.key], role: s.role }))), "add demo staff");
  must(await db.from("shop_sections").insert(DEMO_STAFF.flatMap((s) => s.sections.map((category) => ({ shop_id: shop.id, category, user_id: staff[s.key] })))), "assign sections");
  const sectionOf = (category) => DEMO_STAFF.find((s) => s.sections.includes(category));
  must(await db.from("gold_rates").insert(Object.entries(RATES).map(([karat, aed]) => ({ shop_id: shop.id, karat: Number(karat), aed_per_g: aed, set_by: ownerId }))), "set rates");

  // Each section's person photographed its pieces; the owner added two of them.
  const staffFor = (p, i) => (i % 5 === 4 ? ownerId : staff[sectionOf(p.category)?.key] ?? ownerId);
  const ids = await addPieces(db, shop.id, PIECES, { owner: ownerId, sales: salesId, staffFor, log });
  const idOf = (art) => ids[PIECES.findIndex((p) => p.art === art)];
  // One piece looked after by someone other than its section: the diamond solitaire goes to Priya.
  must(await db.from("pieces").update({ assigned_to: staff.priya }).eq("id", idOf("ring")), "assign the solitaire");

  // A client, and a Digital tray the owner sent her two days ago, which she opened.
  const client = must(
    await db.from("clients").insert({ shop_id: shop.id, salesperson_id: ownerId, name: "Fatima Al Mansoori", phone: "+971503845672", language: "en", preferences: "Likes light pieces for daily wear; prefers 22K." }).select("id").single(),
    "add client",
  );
  const share = must(
    await db.from("shares").insert({
      shop_id: shop.id, salesperson_id: ownerId, client_id: client.id,
      piece_ids: [idOf("bangle"), idOf("ring"), idOf("signet"), idOf("earrings")],
      created_at: ago(54), expires_at: new Date(Date.now() - 54 * 3600 * 1000 + 7 * 86400 * 1000).toISOString(),
    }).select("id, public_token").single(),
    "send a demo tray",
  );
  must(await db.from("share_views").insert({ share_id: share.id, visitor_hash: "demo-fatima", viewed_at: ago(53) }), "open the demo tray");
  must(await db.from("events").insert([
    { shop_id: shop.id, user_id: ownerId, name: "share_created", props: { share_id: share.id, pieces: 4, has_client: true, ai_message: false }, created_at: ago(54) },
    { shop_id: shop.id, user_id: null, name: "share_viewed", props: { share_id: share.id }, created_at: ago(53) },
  ]), "log the demo tray");

  // A second client, who keeps coming back to the tray: 7 opens over 4 days, then a choice this
  // morning that nobody in the shop has opened yet (it goes to Priya and Sana).
  const anjali = must(
    await db.from("clients").insert({ shop_id: shop.id, salesperson_id: ownerId, name: "Anjali Menon", phone: "+971507654321", language: "ml", preferences: "Bridal set for her sister's wedding in March; likes temple designs; budget around AED 45,000." }).select("id").single(),
    "add second client",
  );
  const share2 = must(
    await db.from("shares").insert({
      shop_id: shop.id, salesperson_id: ownerId, client_id: anjali.id,
      piece_ids: [idOf("set"), idOf("necklace"), idOf("earrings"), idOf("bracelet")],
      created_at: ago(96), expires_at: new Date(Date.now() - 96 * 3600 * 1000 + 14 * 86400 * 1000).toISOString(),
    }).select("id, public_token").single(),
    "send the second demo tray",
  );
  const opens = [95, 80, 71, 49, 30, 9, 6];
  must(await db.from("share_views").insert(opens.map((h, i) => ({ share_id: share2.id, visitor_hash: `demo-anjali-${i % 2}`, viewed_at: ago(h) }))), "open the second demo tray");
  must(await db.from("events").insert([
    { shop_id: shop.id, user_id: ownerId, name: "share_created", props: { share_id: share2.id, pieces: 4, has_client: true, ai_message: true }, created_at: ago(96) },
    ...opens.map((h) => ({ shop_id: shop.id, user_id: null, name: "share_viewed", props: { share_id: share2.id }, created_at: ago(h) })),
  ]), "log the second demo tray");

  // The website: a shop window with a few showcase pieces.
  const takenDemo = must(await db.from("shop_sites").select("shop_id").eq("slug", "demo"), "check site address");
  const slug = takenDemo.length ? `demo-${randomUUID().slice(0, 4)}` : "demo";
  must(
    await db.from("shop_sites").insert({
      shop_id: shop.id, slug, published: true, price_mode: "live", whatsapp: ownerPhone,
      address: "Shop 14, Gold Souq, Deira, Dubai", maps_url: "https://maps.google.com/?q=Gold+Souq+Deira+Dubai",
      hours: "Sat–Thu 10:00–22:00 · Fri 16:00–22:00",
      about: {
        en: "A family jeweller in the Deira Gold Souq since 1998. Everyday gold, bridal sets and gifts in 18K to 24K, priced at today's gold rate.",
        ar: "صائغ عائلي في سوق الذهب بديرة منذ عام 1998. ذهب للاستخدام اليومي وأطقم للعرائس وهدايا من عيار 18 إلى 24، بسعر الذهب اليوم.",
        hi: "1998 से देरा गोल्ड सूक़ में एक पारिवारिक जौहरी। रोज़ पहनने का सोना, दुल्हन के सेट और तोहफ़े, 18 से 24 कैरेट में, आज के सोने के भाव पर।",
        ml: "1998 മുതൽ ദേര ഗോൾഡ് സൂക്കിലെ ഒരു കുടുംബ ജ്വല്ലറി. ദിവസേന അണിയാനുള്ള സ്വർണ്ണം, വധുവിനുള്ള സെറ്റുകൾ, സമ്മാനങ്ങൾ, 18 മുതൽ 24 കാരറ്റ് വരെ, ഇന്നത്തെ സ്വർണ്ണ നിരക്കിൽ.",
      },
    }),
    "publish demo website",
  );
  must(await db.from("pieces").update({ on_website: true }).in("id", SHOWCASE.map(idOf)), "choose showcase pieces");

  // Website visits over the last six weeks.
  const views = [];
  for (let d = 0; d < 42; d++) {
    const n = 1 + ((d * 7) % 5);
    for (let v = 0; v < n; v++) {
      const visitor = `demo-${d}-${v}`;
      const at = ago(d * 24 + v * 2 + 1);
      views.push({ shop_id: shop.id, piece_id: null, visitor_hash: visitor, viewed_at: at });
      views.push({ shop_id: shop.id, piece_id: idOf(SHOWCASE[(d + v) % SHOWCASE.length]), visitor_hash: visitor, viewed_at: at });
    }
  }
  must(await db.from("site_views").insert(views), "add website visits");

  // Fatima's answer to the tray (opened in the shop, she bought the signet ring), and two trays
  // made from the website's showcase. Both clients wrote a message with their choice.
  const trays = [
    { code: trayCode(), piece_ids: [idOf("signet"), idOf("bangle")], channel: "whatsapp", created_at: ago(52), opened_at: ago(50), share_id: share.id,
      note: "I'd like the signet ring. Is the bangle available a little smaller? I can come on Thursday evening." },
    { code: trayCode(), piece_ids: [idOf("bracelet"), idOf("earrings")], channel: "in_store", created_at: ago(26), opened_at: null, share_id: null },
    { code: trayCode(), piece_ids: [idOf("ring")], channel: "whatsapp", created_at: ago(3), opened_at: null, share_id: null },
    { code: trayCode(), piece_ids: [idOf("set"), idOf("earrings")], channel: "whatsapp", created_at: ago(5), opened_at: null, share_id: share2.id,
      note: "Could I see the bridal set and the jhumkas in person on Saturday? Is the set also possible in 18K?" },
  ];
  for (const t of trays) {
    const row = must(await db.from("site_trays").insert({ shop_id: shop.id, ...t, opened_by: t.opened_at ? ownerId : null }).select("id").single(), "add tray");
    t.id = row.id;
    must(await db.from("events").insert({ shop_id: shop.id, user_id: null, name: "tray_created", props: { tray_id: row.id, channel: t.channel, pieces: t.piece_ids.length, ...(t.share_id ? { share_id: t.share_id } : {}) }, created_at: t.created_at }), "log tray");
    if (t.opened_at) must(await db.from("events").insert({ shop_id: shop.id, user_id: ownerId, name: "tray_opened", props: { tray_id: row.id }, created_at: t.opened_at }), "log tray");
  }
  const signet = PIECES.find((p) => p.art === "signet");
  must(await db.from("pieces").update({ sold_via: "tray", sold_at: ago(49), sold_value_aed: demoPrice(signet) }).eq("id", idOf("signet")), "record the demo sale");
  must(await db.from("events").insert({ shop_id: shop.id, user_id: ownerId, name: "piece_sold", props: { piece_id: idOf("signet"), tray_id: trays[0].id }, created_at: ago(49) }), "log sale");

  return { shopId: shop.id, slug, token: share.public_token, trays: trays.map((t) => t.code) };
}
