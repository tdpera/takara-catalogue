// Close-ups with the AI clasp check, white backgrounds, the sharper 360° and the 3D model pilot,
// with the outside services replaced by e2e/mock-services.cjs.
const { sql, TMP, visible, until, createShop } = require('./lib.cjs');
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');
const M = process.argv[2], OUT = process.argv[3];
const base = 'http://localhost:3000';
let n = 0;
const shot = (p, name, full = false) => p.screenshot({ path: `${OUT}/${String(++n).padStart(2, '0')}-${name}.png`, fullPage: full });
const check = (label, cond, extra = '') => { console.log((cond ? 'PASS ' : 'FAIL ') + label + (extra !== '' ? '  [' + extra + ']' : '')); if (!cond) process.exitCode = 1; };
const scenario = (s) => fs.writeFileSync(path.join(TMP, 'scenario.txt'), s);
const mockLog = (file) => { try { return fs.readFileSync(path.join(TMP, file), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };

async function login(page, local) {
  await page.goto(base + '/login');
  await page.getByLabel('Mobile number').fill(local);
  await page.getByRole('button', { name: 'Send code on WhatsApp' }).click();
  await page.getByLabel('6-digit code').fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(u => !u.pathname.startsWith('/login'));
  await page.waitForLoadState('networkidle');
}
const queueGone = (p, ms = 60000) => p.waitForFunction(() => !document.querySelector('[aria-controls="queue-panel"]'), null, { timeout: ms });

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors = [];
  const ctx = await browser.newContext({ ...devices['Pixel 5'] });
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push(e.message));

  await login(p, '050 000 0001');
  await createShop(p, 'Clasp Jewellers', base);
  // Takara has chosen BiRefNet, and switched the 3D pilot on for this shop.
  sql("update takara_settings set white_provider = 'birefnet'");
  sql("update shops set model3d_pilot = true where name = 'Clasp Jewellers'");

  // ---------- capture: the AI says the clasp is hidden
  scenario('clasp_hidden');
  await p.goto(base + '/add');
  await p.locator('form[data-ready]').waitFor();
  await p.locator('input[type=file][accept="image/*"]').first().setInputFiles(`${M}/scale-photo-12mp.jpg`);
  await p.getByText("The clasp isn't visible in the main photo.").waitFor({ timeout: 20000 });
  check('AI fill: clasp hidden on a necklace → asks for a clasp close-up', true);
  await shot(p, 'clasp-prompt');
  await p.locator('label', { hasText: 'Add a close-up of the clasp' }).locator('input[type=file]').setInputFiles(`${M}/scale-photo-12mp.jpg`);
  await p.getByText('Clasp clearly visible ✓').waitFor({ timeout: 20000 });
  check('the close-up is checked by AI and passes', true);
  check('the clasp prompt goes once a clasp close-up is added', !(await p.getByText("The clasp isn't visible in the main photo.").isVisible()));
  const closeupReq = mockLog('mock-requests.jsonl').filter((r) => r.kind === 'closeup');
  check('the check asked about the clasp', closeupReq.length === 1 && /clasp/i.test(closeupReq[0].facts), closeupReq.length);

  scenario('closeup_unclear');
  await p.locator('label', { hasText: '+ Hallmark' }).locator('input[type=file]').setInputFiles(`${M}/scale-photo-12mp.jpg`);
  await p.getByText('Hallmark not clear: take it closer, in good light.').waitFor({ timeout: 20000 });
  check('an unclear close-up gets a hint (never blocks saving)', true);
  await p.getByRole('button', { name: 'Remove close-up: Hallmark' }).click();
  check('a close-up can be removed before saving', (await p.getByText('Hallmark not clear').count()) === 0);
  scenario('ok');

  await p.locator('input[type=file][accept="video/*"]').setInputFiles(`${M}/turntable.webm`);
  await p.getByText('Spin ready').waitFor({ timeout: 120000 });
  await shot(p, 'capture-closeups', true);
  await p.getByRole('button', { name: 'Save piece' }).click();
  await p.getByText('Saved. It uploads in the background').waitFor({ timeout: 10000 });
  await queueGone(p, 180000);

  const pid = sql("select id from pieces order by created_at desc limit 1");
  const rows = sql(`select string_agg(type::text||':'||part||':'||sort_order||':'||coalesce(frames,0), ',' order by sort_order, type::text) from piece_media where piece_id='${pid}'`);
  check('main photo, clasp close-up, sprite, video and 72-frame HD 360° saved', rows === 'photo:main:0:0,photo:clasp:1:0,spin_sprite:main:1:24,spin_video:main:2:0,spin_hd:main:3:72', rows);
  const hdFiles = sql(`select count(*) from storage.objects where name like '%${pid}/hd-%' and name ~ '/[0-9]{2}\\.jpg$' and name !~ '/w[a-z0-9]{6}/'`);
  check('72 HD frames uploaded', hdFiles === '72', hdFiles);
  const cell = sql(`select cell_px from piece_media where piece_id='${pid}' and type='spin_hd'`);
  console.log('INFO HD frame size', cell, 'px');

  // ---------- white backgrounds (made by the open app)
  await p.goto(`${base}/p/${pid}`);
  const white = await until(() => sql(`select count(*) from piece_media where piece_id='${pid}' and clean_status='ok'`) === '3', 180000);
  check('both photos and the HD 360° go on white by themselves', white, sql(`select string_agg(type::text||':'||clean_status||':'||clean_frames, ',') from piece_media where piece_id='${pid}' and type in ('photo','spin_hd')`));
  const wFiles = sql(`select count(*) from storage.objects where name like '%${pid}/photo-%-w%'`);
  const wHd = sql(`select count(*) from storage.objects where name like '%${pid}/hd-%' and name ~ '/w[a-z0-9]{6}/[0-9]{2}\\.jpg$'`);
  check('white versions stored beside the originals (originals kept)', wFiles === '4' && wHd === '72' && sql(`select count(*) from storage.objects where name like '%${pid}/photo-%' and name not like '%-w%'`) === '4', `${wFiles} photo files, ${wHd} frames`);
  const reqs = mockLog('mock-services.jsonl').filter((r) => r.service === 'replicate' && r.inputKeys.includes('image'));
  check('one matte request per photo and frame (2 + 72)', reqs.length === 74, reqs.length);
  const cost = sql("select count(*)||'|'||round(sum(cost_usd)::numeric, 4) from ai_requests where kind='white' and status='ok'");
  check('white backgrounds logged with their cost', /^\d+\|0\.0370$/.test(cost), cost);

  await p.reload(); await p.waitForLoadState('networkidle');
  check('staff see each photo is on white', (await p.getByText('On white: customers see this').count()) === 3);
  await shot(p, 'piece-white', true);

  // Gallery: close-ups, zoom, original with the scale.
  await p.getByRole('tab', { name: 'Photos (2)' }).click();
  const mainImg = p.getByRole('group', { name: /Photos of/ }).locator('img').first();
  check('the gallery shows the white version', /-w[a-z0-9]{6}\.jpg/.test(decodeURIComponent(await mainImg.getAttribute('src'))));
  await p.getByRole('button', { name: 'Original', exact: true }).click();
  check('staff can flip to the original with the scale', !/-w[a-z0-9]{6}/.test(decodeURIComponent(await mainImg.getAttribute('src'))));
  await p.getByRole('button', { name: 'Photo 2 of 2: Clasp' }).click();
  check('the clasp close-up is in the gallery', /Clasp$/.test(await p.getByRole('group', { name: /Photos of/ }).locator('img').first().getAttribute('alt')));
  await p.getByRole('button', { name: 'Zoom in' }).first().click();
  check('photos zoom in', (await p.getByRole('button', { name: 'Zoom out' }).first().getAttribute('aria-pressed')) === 'true');
  await shot(p, 'gallery-zoom');

  // HD 360°.
  await p.getByRole('tab', { name: '360°' }).click();
  const slider = p.getByRole('slider').first();
  check('the 360° has 72 angles', (await slider.getAttribute('aria-valuemax')) === '72');
  await slider.focus(); await p.keyboard.press('ArrowRight');
  check('arrow keys turn it', (await slider.getAttribute('aria-valuenow')) === '2');
  const hdShown = await until(async () => /\/hd-[^/]+\/w[a-z0-9]{6}\/0\d\.jpg/.test(decodeURIComponent((await slider.locator('img').last().getAttribute('src')) || '')), 15000);
  check('the HD frames on white replace the sprite', hdShown);

  // Use the original for customers, then back to white.
  await p.getByRole('button', { name: 'Use original for customers' }).first().click();
  await p.getByText('Customers see the original').waitFor({ timeout: 10000 });
  check('a photo can be switched back to the original for customers', sql(`select count(*) from piece_media where piece_id='${pid}' and not use_clean`) === '1');
  await p.getByRole('button', { name: 'Use white for customers' }).click();
  await until(() => sql(`select count(*) from piece_media where piece_id='${pid}' and not use_clean`) === '0', 10000);

  // ---------- 3D model pilot
  await p.getByRole('button', { name: 'Make 3D model' }).click();
  await p.getByText('Building the 3D model.').waitFor({ timeout: 20000 });
  check('a 3D job starts from the stored video', sql(`select job->>'status'||'|'||(job->>'service') from piece_media where piece_id='${pid}' and type='model_3d'`) === 'running|vid2scene');
  const v3d = mockLog('mock-services.jsonl').find((r) => r.version === 'vid2scene-e2e');
  check('the service got the video and the splat limit', v3d && v3d.inputKeys.join(',') === 'video,training_max_num_gaussians');
  await p.getByRole('button', { name: 'Check now' }).click().catch(() => {});
  await p.getByText('Ready. Only staff see it until you show it to customers.').waitFor({ timeout: 60000 });
  const m3d = sql(`select bytes||'|'||(job->>'splats')||'|'||(job->>'cost_usd') from piece_media where piece_id='${pid}' and type='model_3d'`);
  check('the model is converted for phones and stored (32 bytes a splat)', m3d === '96000|3000|0.84', m3d);
  check('3D cost logged', sql("select round(cost_usd::numeric, 2)||'|'||status from ai_requests where kind='model3d'") === '0.84|ok');
  await p.getByRole('button', { name: 'Show to customers' }).click();
  await p.getByText('Customers see the 3D model.').waitFor({ timeout: 10000 });
  await p.getByRole('tab', { name: '3D' }).click();
  const viewer = p.getByRole('img', { name: /3D model/ });
  check('the 3D tab opens the viewer', await visible(viewer, 10000));
  await p.waitForTimeout(3000);
  const viewerState = await p.locator('[role=img][aria-label*="3D model"] [role=status]').textContent().catch(() => null);
  console.log('INFO 3D viewer:', viewerState ?? 'drawn');
  await shot(p, 'model-3d');

  // ---------- the customer's tray
  await p.goto(`${base}/share?ids=${pid}`);
  await p.getByRole('button', { name: 'Create the tray' }).click();
  await p.getByText(/Tray ready. Its link works until/).waitFor();
  const link = await p.locator('#sh-link').inputValue();
  const cust = await browser.newContext({ ...devices['Pixel 5'] });
  const c = await cust.newPage();
  c.on('pageerror', e => errors.push('tray: ' + e.message));
  await c.goto(link); await c.waitForLoadState('networkidle');
  await c.getByRole('button', { name: 'Close-ups & zoom (+1)' }).click();
  const dlg = c.getByRole('dialog');
  await dlg.waitFor();
  check('the tray opens the piece with its tabs', (await dlg.getByRole('tab').count()) === 3, await dlg.getByRole('tab').allTextContents().then((t) => t.join(',')));
  const hdFrame = await until(async () => /\/hd-[^/]+\/w[a-z0-9]{6}\/\d{2}\.jpg/.test(decodeURIComponent((await dlg.getByRole('slider').locator('img').last().getAttribute('src')) || '')), 15000);
  check("the customer's 360° loads the HD frames on white when opened", hdFrame);
  await dlg.getByRole('tab', { name: 'Photos (2)' }).click();
  check('customers see the white photo', /-w[a-z0-9]{6}\.jpg/.test(decodeURIComponent(await dlg.getByRole('group').locator('img').first().getAttribute('src'))));
  check('customers get no "Original" switch', (await dlg.getByRole('button', { name: 'Original', exact: true }).count()) === 0);
  await c.screenshot({ path: `${OUT}/${String(++n).padStart(2, '0')}-tray-closeups.png` });
  const badHd = await c.evaluate(async (tok) => (await fetch('/api/public/share-hd', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: tok, pieceId: '00000000-0000-0000-0000-000000000000' }) })).status, link.split('/').pop());
  check('HD frames only for pieces on that tray', badHd === 404, badHd);
  await cust.close();

  // ---------- edit page: remake the 360° in HD, remove a close-up
  const oldHd = sql(`select id from piece_media where piece_id='${pid}' and type='spin_hd'`);
  await p.goto(`${base}/p/${pid}/edit`); await p.waitForLoadState('networkidle');
  await p.getByRole('button', { name: 'Remake 360° in HD' }).click();
  await p.getByText("Uploading on Wi-Fi. The sharper 360° appears once it's done.").waitFor({ timeout: 120000 });
  await queueGone(p, 180000);
  const newHd = sql(`select string_agg(id::text, ',') from piece_media where piece_id='${pid}' and type='spin_hd'`);
  check('a remade HD 360° replaces the old one', newHd && newHd !== oldHd && !newHd.includes(','), newHd);
  check("the old one's files are removed", sql(`select count(*) from storage.objects where name like '%/hd-${oldHd}/%'`) === '0');
  p.once('dialog', (d) => d.accept());
  await p.getByRole('button', { name: 'Remove close-up: Clasp' }).click();
  await until(() => sql(`select count(*) from piece_media where piece_id='${pid}' and part='clasp'`) === '0', 10000);
  // Left: the main photo, its thumbnail and their white versions.
  check('a close-up and its white version are removed', sql(`select count(*) from storage.objects where name like '%${pid}/photo-%'`) === '4');
  await p.goto(`${base}/p/${pid}`); await p.waitForLoadState('networkidle');
  check('the piece page notes there is no clasp photo', await visible(p.getByText('No clasp photo yet.'), 5000));

  // ---------- Takara: compare the services, pilot switch
  sql("insert into platform_admins (user_id) select id from auth.users where phone like '%500000001' on conflict do nothing");
  await p.goto(base + '/admin/white-test'); await p.waitForLoadState('networkidle');
  check('the comparison page shows the service in use', await visible(p.getByText('New photos go on white with BiRefNet.')));
  await p.locator('input[type=file][multiple]').setInputFiles([`${M}/scale-photo-12mp.jpg`]);
  const both = await until(async () => (await p.locator('figcaption', { hasText: ' s · $' }).count()) === 2, 60000);
  check('a test photo goes through both services', both);
  await p.getByLabel('On dark').check();
  await shot(p, 'white-test', true);
  check('nothing is stored for the test', sql("select count(*) from storage.objects where name like 'admin%'") === '0');
  await p.getByRole('button', { name: 'Use this one' }).first().click();
  await p.getByText('New photos go on white with Photoroom.').waitFor({ timeout: 10000 });
  check('Takara chooses the service', sql('select white_provider from takara_settings') === 'photoroom');

  const shopId = sql("select id from shops where name = 'Clasp Jewellers'");
  await p.goto(`${base}/admin/shops/${shopId}`); await p.waitForLoadState('networkidle');
  await p.getByRole('button', { name: 'Stop the pilot' }).click();
  await p.getByRole('button', { name: 'Start the pilot for this shop' }).waitFor({ timeout: 10000 });
  check('Takara switches the 3D pilot per shop, logged', sql(`select model3d_pilot from shops where id='${shopId}'`) === 'f' && await visible(p.getByText('3D pilot switched off')));

  // ---------- owner: put older photos on white
  await p.goto(base + '/shop'); await p.waitForLoadState('networkidle');
  await p.getByRole('button', { name: 'Put older photos on white' }).click();
  check('owners can queue older photos', await visible(p.getByText(/queued|Nothing to do/), 10000));

  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
