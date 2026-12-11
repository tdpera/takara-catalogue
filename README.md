# Takara

A mobile-first catalogue for gold and jewellery sellers in Dubai. Salespeople photograph a piece
on the scale, the app fills in the details and prices it at today's gold rate, and they share
pieces with clients as a private link, a catalogue image or a WhatsApp message they send
themselves.

**Languages:** English, Arabic (right to left), Hindi, Malayalam. **Works on bad Wi-Fi:** pieces
are saved on the phone first and upload in the background.

**What's in it**
- **Shops and roles:** owner, manager, salesperson. Every shop's data is isolated by row level
  security in the database.
- **Gold rates and pricing:** daily rates per karat (22K, 21K and 18K can be filled from 24K);
  exact decimal pricing with stones, making charges (per gram or flat), extras and VAT.
- **Capture:** photo, karat, category and weight in about 10 seconds; optional 360° spin from a
  turntable video, made on the phone.
- **AI fill:** reads the scale display, purity stamp and design, writes a name and descriptions in
  4 languages, and highlights everything it filled for checking.
- **Catalogue:** grid with spins, filters, search, a piece page with a price breakdown, editing.
- **Digital trays:** staff pick pieces and send a private tray on WhatsApp (live prices, 360°
  spins, the shop's name across each photo, expiring after 1, 7 or 30 days). The customer ticks
  what they'd like to see and sends their choice back or shows a code in the shop; staff open it
  in the Trays tab. Also **Save tray image**: the tray as a picture with a QR code that opens it.
  Nothing is sent automatically.
- **Shop websites:** a shop window for customers (`<shop>.<your domain>`, or `/site/<shop>`
  before a domain is set up), in 4 languages: introduction, "Ask for a tray", how to visit, and
  at most 12 showcase pieces the owner picks. The rest of the catalogue stays private (designs can
  be copied). Prices live, as "from" (gold value only) or not at all. Nothing is sold online.
- **Sales and reports:** marking a piece sold asks how the customer found it (walk-in, website,
  tray code, tray we sent, returning client). Owners get a **monthly report**; Takara's own team
  gets a **dashboard** of every shop (`/admin`). See DECISIONS.md 25-26.
- **Takara runs it:** new shops sign up and wait for Takara's approval; Takara can suspend and
  reactivate them, and `/admin` shows what **needs attention** across all shops. See DECISIONS.md 27
  and "How Takara works (step by step)" below.
- **Demo:** sign in with 050 000 0001 and code 123456 (shown on the sign-in page) and tap
  **Load the demo shop**.
- **Design:** "Maison" (Bodoni Moda and Manrope on ivory, black velvet and gold). Signed-out
  visitors get an introduction page with a live 3D gold ring (WebGL, no library) and the app's
  story told as you scroll; photos fly between pages, prices roll into place. All motion is CSS
  or small, guarded scripts, and switches off for reduced motion. See DECISIONS.md 22–23.

Why things were built the way they were is in **[DECISIONS.md](DECISIONS.md)**.

**Stack:** Next.js 15 (App Router, TypeScript), Tailwind CSS 4, Supabase (Postgres, phone sign-in,
Storage, RLS), the Claude API (server side only), deployed on Vercel.

---

## Run it locally

You need **Node 20+**, **pnpm 10** and **Docker** (for the local Supabase).

```bash
pnpm install
```

```bash
pnpm db:start
```

`db:start` starts Supabase in Docker and prints its URL and keys (print them again any time with
`pnpm exec supabase status`). Then:

```bash
cp .env.example .env.local
```

Fill in `.env.local` from what `db:start` printed:

| `.env.local` | from `pnpm db:start` |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `API_URL` / "API URL" (usually `http://127.0.0.1:54321`) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `ANON_KEY` / "anon key" (the long `eyJ…` value) |
| `SUPABASE_SERVICE_ROLE_KEY` | `SERVICE_ROLE_KEY` / "service_role key" (the long `eyJ…` value) |

Add some demo data and start the app:

```bash
pnpm seed
```

```bash
pnpm dev
```

Open http://localhost:3000 and sign in with **050 000 0001**. No message is sent locally: the
code is always **123456**. The test numbers `050 000 0001` to `050 000 0004` are set in
`supabase/config.toml`.

`pnpm seed` creates **Demo Store**:
- 10 pieces (bangles, rings, chain, necklace, jhumkas, pendant, bracelet, bridal set), two with
  360° spins, one reserved and one sold;
- today's gold rates, a team of 4 sample staff with their sections;
- two clients with Digital trays (one opened 7 times) and their messages, and a website.

The owner is 050 000 0001 and a salesperson is 050 000 0002. Pictures are photo-quality renders
(`scripts/demo-photos`). Running it again replaces the demo shop.

To try AI fill locally, add `ANTHROPIC_API_KEY` to `.env.local` and restart `pnpm dev`.

> The service worker (offline support, image cache) only runs in production builds. To try it
> locally: `pnpm build && pnpm start`.

### Scripts

| Command | What it does |
|---|---|
| `pnpm dev` | Development server |
| `pnpm build`, `pnpm start` | Production build and server |
| `pnpm db:start`, `pnpm db:stop` | Local Supabase in Docker |
| `pnpm db:reset` | Recreate the local database from `supabase/migrations` (**deletes local data**) |
| `pnpm seed` | Demo shop with 10 pieces (see above) |
| `pnpm test` | Unit tests: pricing, rates, AI output checks, messages, filters |
| `pnpm test:db` | Database tests: shop isolation, roles, AI limits, share links (needs `db:start`) |
| `pnpm e2e --yes` | Browser tests on a production build (needs `db:start`; **resets the local database**) |
| `pnpm lint`, `pnpm typecheck`, `pnpm db:lint` | ESLint, TypeScript, Supabase security linter |

### Tests

- **Unit** (`src/**/*.test.ts`, about 120 tests) and **database** (`tests/db`, about 55 tests) run
  with Vitest. The database tests sign in as real users through the public API, exactly as the
  app does, and check that shops can't see each other's data.
- **Browser** (`e2e/`, about 160 checks) uses Playwright with an emulated Pixel 5. The suites:
  capture (including slow 3G and offline), AI fill, catalogue and sharing. A local stand-in
  replaces the Claude API, so the tests are free and can cover rate limits, refusals and broken
  replies. The first time, install the browser with `pnpm exec playwright install chromium`.
  Screenshots go to `e2e/.tmp/out/`.

---

## Environment variables

| Variable | Where it's used | Required |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Browser and server | Yes |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Browser and server. Public by design: row level security decides what each user can do. | Yes |
| `NEXT_PUBLIC_SITE_URL` | The app's address, used in share links and tray QR codes, e.g. `https://app.takara.ae` | Yes in production |
| `NEXT_PUBLIC_SITE_DOMAIN` | The domain shop websites live under, e.g. `takara.ae` gives `alnoor.takara.ae`. Leave unset until the domain is set up: websites then live at `<app>/site/<shop>`. | No |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server only.** Signs images for the public share page, reads shop websites (their database functions return making charges, so only the server may call them); used by `pnpm seed`. Never expose it. | Yes, for share links and websites |
| `NEXT_PUBLIC_DEMO_LOGIN` | `off` hides the demo number and code on the sign-in page and the "Load the demo shop" button. | No |
| `TAKARA_WHATSAPP` | **Server only.** Takara's own WhatsApp number (e.g. `+971501234567`). Shops waiting for approval (or suspended) get a "Message Takara on WhatsApp" link. | No |
| `NEXT_PUBLIC_DEMO_PHONE` | The demo account's number (a Supabase test number with code 123456). Default `+971500000001`. | No |
| `ANTHROPIC_API_KEY` | **Server only.** AI fill and "Write with AI". Without it, those buttons say AI isn't set up. | No |
| `ANTHROPIC_MODEL` | Claude model. Default `claude-opus-5-5`. | No |
| `ANTHROPIC_EFFORT` | `low` (default), `medium`, `high`… Higher is slower and costs more. | No |
| `REPLICATE_API_TOKEN` | **Server only.** White backgrounds with BiRefNet, and the 3D pilot with vid2scene. | For white backgrounds (BiRefNet) and the 3D pilot |
| `PHOTOROOM_API_KEY` | **Server only.** White backgrounds with Photoroom (or just to compare). | No |
| `KIRI_API_KEY` | **Server only.** The 3D pilot with KIRI Engine instead of vid2scene. | No |
| `BIREFNET_VERSION`, `VID2SCENE_VERSION` | Pin a Replicate model version. Default: BiRefNet's tested version; vid2scene's latest. | No |
| `REPLICATE_BASE_URL`, `PHOTOROOM_BASE_URL`, `KIRI_API_BASE` | Other API addresses (the browser tests point them at a local stand-in). | No |

The SMS/WhatsApp provider for sign-in codes (Twilio) is configured in Supabase, not here.

---

## Deploy (Supabase + Vercel)

### 1. Supabase

1. Create a project at [supabase.com](https://supabase.com). Choose the region closest to your
   shops; for Dubai that's usually Mumbai (`ap-south-1`) unless your plan offers a Middle East
   region.
2. Apply the database schema from this repo (tables, security rules, functions and storage
   buckets are all in `supabase/migrations`).

   **Easiest (no command line):** in the Supabase dashboard open **SQL Editor → New query**,
   paste the whole of [`supabase/setup.sql`](supabase/setup.sql) and press **Run**. Do this once,
   on a new empty project. (`setup.sql` is all the migrations joined, made by
   `pnpm db:setup-sql`.)

   **Or with the Supabase CLI**, which also handles later updates. Log in:

   ```bash
   pnpm exec supabase login
   ```

   Link the project (the reference is in its URL):

   ```bash
   pnpm exec supabase link --project-ref <your-project-ref>
   ```

   Then push the migrations:

   ```bash
   pnpm exec supabase db push
   ```

3. **Sign-in by phone:**
   - Authentication → Sign In / Providers → **Phone**: enable it and connect **Twilio** (Account
     SID, Auth Token, and a Message Service SID or Twilio Verify).
   - Codes are sent on WhatsApp first, with SMS as the fallback. WhatsApp needs a WhatsApp sender
     approved in Twilio. Until that's ready, staff can tap "Send by SMS instead".
   - To demo without sending messages, add test numbers and fixed codes on the same page.
4. **Plan limits:** the free plan limits uploads to **50 MB per file**. Photos and spins are far
   smaller, but original spin videos over 50 MB need the Pro plan; the bucket itself allows
   100 MB.
5. From Project Settings → API keys, copy the **URL**, the **anon/publishable key** and the
   **service_role/secret key**.

### 2. Vercel

1. Push this repository to GitHub and import it in [Vercel](https://vercel.com). It detects
   Next.js; keep the defaults (install `pnpm install`, build `pnpm build`).
2. Add the environment variables from the table above, for Production (and Preview if you use
   it). Set `NEXT_PUBLIC_SITE_URL` to the production address, e.g. `https://your-app.vercel.app`
   or your own domain.
3. In Project → Settings → Functions, set the **function region next to your Supabase region**
   (e.g. Mumbai, `bom1`). Every page talks to the database, so this matters more than anything
   else for speed.
4. Deploy. The AI route needs up to 60 seconds, which fits every Vercel plan.
5. Changing a `NEXT_PUBLIC_` variable needs a new deployment, because they're built into the app.

### 3. After the first deploy

- Sign in with your own number and create your shop, or load the demo shop for your number. Run
  this from your machine with `.env.local` pointing at the **production** project:

  ```bash
  pnpm seed --remote --owner +9715XXXXXXXX
  ```

- Set today's gold rates (Gold rates tab) before sharing prices.
- Invite staff from the Team tab. They sign in with their own numbers.
- Check on a real mid-range Android phone: capture speed, the 360° recording (Android records
  MP4), WhatsApp links and the "Add to home screen" install.
- Run Lighthouse on the live site; the local build scores 91–99 on mobile.

### Updating

New migrations in `supabase/migrations` are applied with `pnpm exec supabase db push`, before
deploying the code that needs them. Without the CLI: paste the file from `supabase/updates/`
that the app names into the dashboard's **SQL Editor** and press Run. If the code is deployed
before the database is updated, every page says exactly which file to paste (instead of an
error) and recovers by itself once it's run. When you change `public/sw.js` in a way that should drop old
caches, bump its `VERSION`.

### Shop websites, trays and the Takara dashboard

1. **Database:** paste the file from `supabase/updates/` that the app names into the SQL Editor
   and run it: `update-shop-approval.sql` if you already ran the Digital trays update,
   `update-digital-trays.sql` if you ran only the websites one, else `update-websites-and-trays.sql`.
2. **Make yourself a Takara admin** (for `/admin`). In the SQL Editor, with your number in
   international format without the `+`:

   ```sql
   insert into public.platform_admins (user_id)
   select id from auth.users where phone = '9715XXXXXXXX';
   ```

3. **A shop's website:** in the app, Shop → Website: choose the address, prices and WhatsApp
   number, tick "Website is live", save. It's at `<app>/site/<address>` straight away.
4. **Your own domain for shop websites** (optional, e.g. `takara.ae`): Vercel → Project →
   Settings → Domains: add `app.takara.ae` for the app and the wildcard `*.takara.ae` for shops
   (Vercel asks you to use its nameservers for wildcards). Then set `NEXT_PUBLIC_SITE_URL` to
   `https://app.takara.ae` and `NEXT_PUBLIC_SITE_DOMAIN` to `takara.ae`, and redeploy. Locally,
   `http://<address>.localhost:3000` works without any setup.
5. **The demo** for pitching and judging: in Supabase, Authentication → Sign In / Providers →
   Phone, add the test number `971500000001` with code `123456` (once). Then sign in with
   050 000 0001 / 123456 and tap **Load the demo shop**: catalogue, website at `/site/demo`,
   trays, a team, two clients and a report, ready in about 30 seconds. Its pictures are
   photo-quality renders of sample pieces; the shop is called Demo Store.
   The demo shop never needs approval.

### Staff responsibility, Contact Takara and client interest

1. **Database:** paste `supabase/updates/update-staff-contact.sql` into the SQL Editor and run it
   (or the file the app names, if your database is older).
2. **Rebuild the demo:** sign in with 050 000 0001 and tap **Rebuild the demo shop** on the Company
   page (it becomes "Demo Store", with a team and a second client).
3. **Remove a shop you don't want** (for example a test shop on the demo number): `/admin` → the
   shop → **Delete shop**, type its name, confirm. This can't be undone.
4. **Messages from shops** arrive in `/admin/messages` and under "Needs attention".
5. **Before a pitch:** on the demo number, open **Company** → "Shop name for this pitch", type the
   retailer's name and save. Rebuilding the demo shop keeps that name.

### White backgrounds, close-ups and the 3D model pilot

1. **Database:** paste `supabase/updates/update-detail-photos.sql` into the SQL Editor and run it
   (the app names it too).
2. **Accounts** (never paste keys into a chat, an email or the code):
   - [Replicate](https://replicate.com): for BiRefNet white backgrounds and the vid2scene 3D pilot.
     Account → API tokens → create one.
   - [Photoroom](https://www.photoroom.com/api): only to compare (its free trial covers about 10
     photos). Dashboard → API key.
   - KIRI Engine: only if you want to try it for 3D.
3. **Keys:** Vercel → Project → Settings → Environment Variables: add `REPLICATE_API_TOKEN` (and
   `PHOTOROOM_API_KEY`, `KIRI_API_KEY` if you have them) for Production, then **Redeploy**.
4. **Choose the white-background service:** `/admin` → **White backgrounds and 3D**
   (`/admin/white-test`). Upload 5–10 hard photos (fine chains, filigree, a clasp), compare at full
   zoom and on dark, then tap **Use this one**. Until you choose, nothing goes on white. Nothing
   you upload there is stored.
5. **Older photos:** the owner taps **Put older photos on white** on the Shop tab (photos go on
   white while the app is open).
6. **3D pilot:** on a shop's page in `/admin`, **Start the pilot for this shop**. Its owners and
   managers then get **Make 3D model** on pieces with a 360° video. For a good model: soft, even
   light (a light tent; no spotlights), a matte grey or white turntable, two turns at two camera
   heights (low, about 15°, and high, about 45°), the clasp laid open facing the camera on one
   turn. The guide is in the app too. Results appear in a few minutes; switch **Show to
   customers** on only for models that look right.

Costs show on `/admin` with the AI cost: BiRefNet about $0.0005 a photo ($0.04 for a 72-frame HD
360°), Photoroom about $0.02 a photo ($1.44 a 360°), a 3D model usually under $1.

### How Takara works (step by step)

**You (Takara), once**
1. Run the database update the app names (above).
2. Make your number a Takara admin (the SQL above). The Shop tab then shows **Takara dashboard**
   (`/admin`). Optionally set `TAKARA_WHATSAPP` in Vercel so waiting shops can message you.

**A new shop signs up**
1. The owner opens the app, signs in with their mobile number and enters the shop's name.
2. They see "*Shop* is waiting for approval". Nothing in the app works for them yet.

**You approve it**
1. `/admin` → **Waiting for approval** lists the shop, the owner's name and number. Tap the number
   to talk on WhatsApp (e.g. to arrange the setup fee).
2. Tap **Approve**. The owner taps **Check again** (or reopens the app) and is in.
3. Later, on the shop's page: **Suspend** (e.g. unpaid: staff are locked out, tray links and the
   website stop; nothing is deleted) and **Reactivate**.

**The shop, every day**
1. **Rates:** set today's gold rates (22K, 21K and 18K can be filled from 24K).
2. **Add:** photograph each piece on the scale; AI fills in the details; check and save. If the
   AI says the clasp isn't visible, add a close-up of the clasp (and the back, hallmark, stones
   if useful). Record the turntable video for the 360°. Photos go on white by themselves; the
   original with the scale is always kept.
3. **Team:** invite staff by phone number (salespeople, managers).
4. The whole catalogue stays private to the shop's staff.

**Sharing with a customer**
1. In the catalogue, select pieces → **Send tray** → pick (or add) the client → choose how long
   the link works (1, 7 or 30 days) → **Create the tray**.
2. **Send on WhatsApp** (WhatsApp opens with the message; the salesperson presses send), or
   **Save tray image**: a picture of the pieces with prices, the shop's name across each photo and
   a QR code to the tray, to send on any app or print. Either can be done again later from
   **Trays → Trays you sent**.

**The customer**
1. Opens the tray (the link, or by scanning the QR code). They see only those pieces.
2. Ticks the ones they'd like to see, then **sends their choice** on WhatsApp or **shows the
   code** in the shop.
3. Staff type the code (or scan it) in **Trays**, bring out the pieces, and mark what sells as
   sold ("How did they find it?").

**You, any time**
- `/admin` → **Needs attention**: customers waiting for a reply, AI errors, unfinished uploads,
  old gold rates, quiet shops. Tap one to open that shop: its monthly report, activity and status.

---

## Project layout

```
src/app/            pages and server actions (/, /add, /p/[id], /share, /shares, /clients,
                    /trays, /rates, /shop, /website, /report, /team, /login, /admin,
                    /s/[token] public share page, /site/[slug] shop websites, /api/ai/fill,
                    /api/media/white white backgrounds, /api/model3d 3D pilot jobs)
src/components/     shared UI (spin viewer, photo gallery, 3D viewer, price breakdown, …)
src/lib/            pricing, rates, formatting, AI (server-only Claude client + checks),
                    upload queue (IndexedDB), share messages and image, Supabase clients,
                    white/ (matte services + compositing), model3d/ (3D services, .ply → .splat)
src/i18n/           strings in en, ar, hi, ml (Arabic, Hindi and Malayalam need native review)
supabase/           config and SQL migrations (schema, RLS, functions, storage)
scripts/            seed script and its demo illustrations
tests/db/           database and security tests
e2e/                browser tests, fixtures and stand-ins for Claude and the image/3D services
public/sw.js        service worker (offline pages, image cache)
```
