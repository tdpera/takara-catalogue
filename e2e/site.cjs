// Shop websites, trays, sold attribution, the monthly report and the Takara dashboard.
// Starts from the demo seed (a published website at "demo", trays, a second quieter shop).
const { sql, visible, until } = require('./lib.cjs');
const { chromium, devices } = require('playwright');
const { execFileSync } = require('child_process');
const path = require('path');
const OUT = process.argv[3];
const app = 'http://localhost:3000';
const site = 'http://demo.localhost:3000';
let n = 0;
const shot = (p, name, full = false) => p.screenshot({ path: `${OUT}/${String(++n).padStart(2, '0')}-${name}.png`, fullPage: full });
const check = (label, cond, extra = '') => { console.log((cond ? 'PASS ' : 'FAIL ') + label + (extra !== '' ? '  [' + extra + ']' : '')); if (!cond) process.exitCode = 1; };

async function login(page, local) {
  await page.goto(app + '/login');
  await page.getByLabel('Mobile number').fill(local);
  await page.getByRole('button', { name: 'Send code on WhatsApp' }).click();
  await page.getByLabel('6-digit code').fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(u => !u.pathname.startsWith('/login'));
  await page.waitForLoadState('networkidle');
}
const go = async (p, url) => { await p.goto(url); await p.waitForLoadState('networkidle'); };
const html = async (p, url) => { await go(p, url); return p.content(); };

(async () => {
  // The database was just reset and its services restart: give the seed a few tries.
  for (let i = 1; ; i++) {
    try {
      execFileSync('node', ['scripts/seed.mjs'], { cwd: path.join(__dirname, '..'), encoding: 'utf8', stdio: 'pipe' });
      break;
    } catch (e) {
      if (i >= 4) { console.log('FAIL demo seed  [' + String(e.stderr || e.message).slice(0, 400) + ']'); throw e; }
      await new Promise((r) => setTimeout(r, 4000));
    }
  }
  const shop = sql("select shop_id from shop_sites where slug='demo'");
  const pid = (sku) => sql(`select id from pieces where shop_id='${shop}' and sku='${sku}'`);
  const browser = await chromium.launch();
  const errors = [];

  // ---------- a customer on the shop's own address (no login)
  const cc = await browser.newContext({ ...devices['Pixel 5'] });
  const c = await cc.newPage();
  c.on('pageerror', (e) => errors.push('customer at ' + c.url() + ': ' + e.message.slice(0, 120)));
  const views0 = Number(sql(`select count(*) from site_views where shop_id='${shop}'`));
  await go(c, site + '/');
  check('a real visit is counted', await until(() => Number(sql(`select count(*) from site_views where shop_id='${shop}'`)) > views0));
  check('website home shows the shop', await visible(c.getByRole('heading', { name: 'Demo Store' })));
  check("no Takara launch film on a shop's website", (await c.locator('.splash').count()) === 0);
  await shot(c, 'site-home', true);
  check('the website shows only the showcase, never the whole catalogue', (await c.locator('#showcase ul > li').count()) === 5 && !(await c.locator('main').innerText()).includes('Box link chain'));
  const askHref = await c.getByRole('link', { name: 'Ask for a tray' }).first().getAttribute('href');
  check('"Ask for a tray" opens WhatsApp to the shop with the request written', askHref.startsWith('https://wa.me/971500000001') && /send me a tray/.test(decodeURIComponent(askHref)));
  await go(c, site + '/collection');
  check('the old collection address goes to the showcase', c.url().endsWith('/#showcase'));
  await go(c, site + '/p/DS-0003');
  check("a piece that isn't in the showcase has no page", await visible(c.getByText("This piece isn't on the website.")));

  for (const u of ['/', '/p/DS-0002', '/visit']) {
    const h = await html(c, site + u);
    check(`no making charges or extras in ${u}`, !/making|extras_aed|stone_g/.test(h));
  }

  // Price on the website = price in the app.
  await go(c, site + '/p/DS-0002');
  const sitePrice = (await c.locator('main [data-price]').first().innerText()).trim();
  check('piece page: price, code and description', /^AED [\d,]+$/.test(sitePrice) && await visible(c.getByText('DS-0002').first()) && await visible(c.getByText('About this piece')));
  await shot(c, 'site-piece', true);

  // Price modes and stale rates.
  sql("update shop_sites set price_mode='from' where slug='demo'");
  await go(c, site + '/p/DS-0002');
  check('"from" mode shows only a starting price', /^From AED [\d,]+$/.test((await c.locator('main [data-price]').first().innerText()).trim()));
  sql("update shop_sites set price_mode='ask' where slug='demo'");
  await go(c, site + '/p/DS-0002');
  check('"ask" mode shows no price', (await c.locator('main [data-price]').first().innerText()).trim() === 'Ask for price' && !/AED \d/.test(await c.locator('main').innerText()));
  sql("update shop_sites set price_mode='live' where slug='demo'");
  sql(`update gold_rates set set_at = set_at - interval '5 days' where shop_id='${shop}'`);
  await go(c, site + '/p/DS-0002');
  check('rates older than 3 days: price hidden', (await c.locator('main [data-price]').first().innerText()).trim() === "Ask for today's price");
  sql(`update gold_rates set set_at = set_at + interval '5 days' where shop_id='${shop}'`);

  // A piece taken off the showcase disappears, and so do its images.
  const photo = sql(`select storage_path from piece_media where piece_id='${pid('DS-0005')}' and type='photo'`);
  const imgOk = await c.request.get(`${app}/site-img/demo/${photo}`);
  check('website images are served, cached', imgOk.status() === 200 && /max-age/.test(imgOk.headers()['cache-control'] ?? ''));
  const chainPhoto = sql(`select storage_path from piece_media where piece_id='${pid('DS-0003')}' and type='photo'`);
  check("images of pieces outside the showcase aren't served", (await c.request.get(`${app}/site-img/demo/${chainPhoto}`)).status() === 404);
  sql(`update pieces set on_website=false where id='${pid('DS-0005')}'`);
  await go(c, site + '/');
  check('a piece taken off the showcase is not listed', !(await c.locator('main').innerText()).includes('Floral jhumka earrings'));
  await go(c, site + '/p/DS-0005');
  check('and has no page', await visible(c.getByText("This piece isn't on the website.")));
  check("a hidden piece's image isn't served", (await c.request.get(`${app}/site-img/demo/${photo}?x=1`)).status() === 404);
  for (const bad of ['x/..%2F..%2Fetc%2Fpasswd', 'abc.png', `${shop}/logo-x.png`]) {
    const res = await c.request.get(`${app}/site-img/demo/${bad}`, { maxRedirects: 0 });
    const st = res.status();
    check(`a made-up image path is refused (${bad})`, [400, 404, 307].includes(st) && !(res.headers()['content-type'] ?? '').startsWith('image/'), String(st));
  }

  // The tray: add from the showcase, show in the shop, send on WhatsApp.
  await go(c, site + '/');
  await c.getByRole('button', { name: /^Add .* to your tray$/ }).nth(0).click();
  await c.getByRole('button', { name: /^Add .* to your tray$/ }).nth(0).click();
  check('tray count in the header', (await c.locator('header a[href="/tray"]').innerText()).includes('2'));
  await go(c, site + '/tray');
  check('tray page lists the pieces', (await c.locator('main ol > li').count()) === 2);
  await c.getByRole('button', { name: 'Show in the shop' }).click();
  await c.locator('[data-tray-code]').waitFor();
  const code = (await c.locator('[data-tray-code]').innerText()).trim();
  check('"Show in the shop" gives a 6-character code and a QR', /^[A-HJKMNP-Z2-9]{6}$/.test(code) && (await c.locator('[role=img] svg').count()) === 1, code);
  check('the tray is saved for the shop', sql(`select channel from site_trays where shop_id='${shop}' and code='${code}'`) === 'in_store');
  await shot(c, 'site-tray-code', true);
  let wa = null;
  await c.route(/wa\.me/, (r) => { wa = r.request().url(); r.abort(); });
  await go(c, site + '/tray');
  await c.getByRole('button', { name: 'Send on WhatsApp' }).click();
  await until(() => wa !== null);
  const text = wa ? new URL(wa).searchParams.get('text') : '';
  check('WhatsApp opens with the tray written out (the customer presses send)', wa?.startsWith('https://wa.me/971500000001') && text.includes(code) && /DS-\d{4}/.test(text), text.replace(/\n/g, ' / '));
  await go(c, site + '/t/' + code);
  check("the tray's own page shows the code and pieces", await visible(c.getByRole('heading', { name: code })) && (await c.locator('main ol > li').count()) === 2);

  // Path address, language, unknown shop.
  await go(c, app + '/site/demo');
  check('also served at /site/<slug>', await visible(c.getByRole('heading', { name: 'Demo Store' })));
  await go(c, site + '/?lang=ar');
  check('Arabic, right to left, remembered', (await c.evaluate(() => document.documentElement.dir)) === 'rtl' && (await (await go(c, site + '/visit'), c.evaluate(() => document.documentElement.lang))) === 'ar');
  await shot(c, 'site-ar');
  await go(c, app + '/site/no-such-shop');
  check('unknown website: not found', await visible(c.getByText("This page doesn't exist.")));
  const bot = await browser.newContext({ userAgent: 'WhatsApp/2.24.25.76 A' });
  const v1 = Number(sql(`select count(*) from site_views where shop_id='${shop}'`));
  const r = await (await bot.newPage()).request.post(app + '/api/public/site/view', { headers: { origin: app, 'content-type': 'application/json' }, data: { slug: 'demo' } });
  check('link previews are not counted as visits', r.status() === 204 && Number(sql(`select count(*) from site_views where shop_id='${shop}'`)) === v1);

  // ---------- staff: open the tray, sell from it, record how a sale was found
  const oc = await browser.newContext({ ...devices['Pixel 5'] });
  await oc.addInitScript(() => { try { sessionStorage.setItem('souq.splash', '1'); } catch {} });
  const o = await oc.newPage();
  o.on('pageerror', (e) => errors.push('owner: ' + e.message));
  await login(o, '050 000 0001');
  check('Trays and Company tabs on phones', (await o.locator('nav.bottom-nav').innerText()).includes('TRAYS') && (await o.locator('nav.bottom-nav').innerText()).includes('COMPANY'));
  await go(o, app + '/trays?code=' + code.toLowerCase());
  check('typing the code opens the tray (any case)', /\/trays\/[0-9a-f-]{36}$/.test(o.url()));
  check('opening records the visit', sql(`select opened_at is not null from site_trays where code='${code}'`) === 't');
  await o.getByRole('button', { name: /^Mark .* as sold from this tray$/ }).first().click();
  await o.getByText('Sold from tray').first().waitFor();
  check('sold from a tray: recorded as found through the tray, with a value', /^tray \d+\.\d\d$/.test(sql(`select sold_via||' '||sold_value_aed from pieces where shop_id='${shop}' and sold_via='tray' and sold_at > now() - interval '5 minutes'`)));
  await shot(o, 'app-tray', true);
  await go(o, app + '/trays?code=ZZZZZZ');
  check('a wrong code says so', await visible(o.getByText('No tray with the code ZZZZZZ')));

  await go(o, app + '/p/' + pid('DS-0003'));
  await o.getByRole('radio', { name: 'Sold', exact: true }).evaluate((el) => el.click());
  await o.getByRole('checkbox', { name: /Walk-in/ }).evaluate((el) => el.click());
  check('"How did they find it?" right after Sold is saved', await until(() => sql(`select sold_via from pieces where id='${pid('DS-0003')}'`) === 'walk_in'));
  check('the sale records today\'s price', Number(sql(`select sold_value_aed from pieces where id='${pid('DS-0003')}'`)) > 0);
  await shot(o, 'app-sold-how', true);
  await o.getByRole('radio', { name: 'In stock', exact: true }).evaluate((el) => el.click());
  check('un-selling clears how and when', await until(() => sql(`select coalesce(sold_via,'-')||coalesce(sold_at::text,'-') from pieces where id='${pid('DS-0003')}'`) === '--'));
  await o.getByRole('switch', { name: 'In the website showcase' }).evaluate((el) => el.click());
  check('add a piece to the showcase from its page', await until(() => sql(`select on_website from pieces where id='${pid('DS-0003')}'`) === 't'));

  await go(o, app + '/website');
  await o.getByLabel('Opening hours').fill('Daily 10:00–22:00');
  await o.getByRole('button', { name: 'Save website' }).click();
  await o.getByText('Saved.').waitFor();
  await go(c, site + '/visit');
  check('website settings show on the website', await visible(c.getByText('Daily 10:00–22:00')));
  await go(o, app + '/website');
  await o.getByLabel('Address', { exact: true }).fill('admin');
  await o.getByRole('button', { name: 'Save website' }).click();
  check('reserved addresses are refused', await visible(o.getByText(/Use 3–40 lowercase/)));

  await go(o, app + '/report');
  await o.getByRole('heading', { name: 'Monthly report' }).waitFor();
  const rep = await o.locator('main').innerText();
  check('monthly report: website, trays and how buyers found what they bought', /website visitors/i.test(rep) && /tray code in the shop/i.test(rep) && /most-viewed pieces/i.test(rep));
  await shot(o, 'app-report', true);

  await go(o, app + '/admin');
  await o.getByRole('heading', { name: 'Shops' }).waitFor({ timeout: 15000 });
  const adm = await o.locator('main').innerText();
  check('Takara dashboard lists every shop with flags', adm.includes('Demo Store') && adm.includes('Gold Line Jewellery (demo)') && /no website/i.test(adm) && /rates not updated/i.test(adm));
  await shot(o, 'admin', true);
  await o.getByRole('link', { name: 'Demo Store' }).click();
  await o.waitForURL(/\/admin\/shops\//); await o.getByRole('heading', { name: 'Recent activity' }).waitFor({ timeout: 15000 });
  const detail = await o.content();
  check("shop detail: activity in plain words", detail.includes(`Staff opened tray ${code}`));
  check('the dashboard never shows client names or numbers', !detail.includes('Fatima') && !detail.includes('503845672') && !detail.includes('50 384 5672'));
  await shot(o, 'admin-shop', true);

  // ---------- a new shop waits for Takara's approval (seeded: Pearl Souq Jewellers, 050 000 0004)
  await go(o, app + '/admin');
  const waitList = o.locator('section', { has: o.getByRole('heading', { name: /^Waiting for approval/ }) });
  check("waiting shops are listed with the owner's WhatsApp", /Pearl Souq Jewellers/.test(await waitList.innerText()) && /Rashid/.test(await waitList.innerText())
    && (await waitList.getByRole('link', { name: /50 000 0004/ }).getAttribute('href')) === 'https://wa.me/971500000004');
  check("the demo shops never wait for approval and aren't counted in Needs attention", !/\(demo\)/.test(await waitList.innerText()) && await visible(o.getByText('Nothing needs attention right now.')));
  check('the demo shops are marked Demo', (await o.locator('table').getByText('Demo', { exact: true }).count()) === 2);
  await shot(o, 'admin-approvals', true);
  const nc = await browser.newContext({ ...devices['Pixel 5'] });
  await nc.addInitScript(() => { try { sessionStorage.setItem('souq.splash', '1'); } catch {} });
  const nw = await nc.newPage();
  nw.on('pageerror', (e) => errors.push('new shop: ' + e.message));
  await login(nw, '050 000 0004');
  check('a shop waiting for approval sees the waiting screen, not the app', await visible(nw.getByRole('heading', { name: 'Pearl Souq Jewellers is waiting for approval' })) && new URL(nw.url()).pathname === '/welcome');
  await go(nw, app + '/');
  check('and the catalogue sends them back to it', new URL(nw.url()).pathname === '/welcome' && !(await nw.content()).includes('Demo Store'));
  await shot(nw, 'waiting', true);
  await waitList.getByRole('button', { name: 'Approve Pearl Souq Jewellers' }).click();
  check('Approve opens the shop', await until(() => sql("select status from shops where name='Pearl Souq Jewellers'") === 'active'));
  await nw.getByRole('button', { name: 'Check again' }).click();
  await nw.waitForURL(app + '/');
  check('once approved, the owner is straight in their (empty) catalogue', await visible(nw.getByText('No pieces yet')));
  // A customer's choice nobody opened for two days, and rates never set: Needs attention.
  const pearl = sql("select id from shops where name='Pearl Souq Jewellers'");
  sql(`insert into site_trays (shop_id, code, piece_ids, channel, created_at) values ('${pearl}', 'QQQQ22', array[gen_random_uuid()], 'whatsapp', now() - interval '2 days')`);
  await go(o, app + '/admin');
  const att = await o.locator('section', { has: o.getByRole('heading', { name: 'Needs attention' }) }).innerText();
  check('Needs attention: customers waiting first, then the rest', /Pearl Souq Jewellers: Customer choices not opened for over a day: 1/.test(att) && /Pearl Souq Jewellers: Gold rates never set/.test(att)
    && att.indexOf('Customer choices') < att.indexOf('Gold rates never set') && !/\(demo\)/.test(att), att.replace(/\n/g, ' | '));
  await shot(o, 'admin-attention', true);
  await o.getByRole('link', { name: /Pearl Souq Jewellers: Customer choices/ }).click();
  await o.waitForURL(/\/admin\/shops\//);
  await o.getByRole('button', { name: 'Suspend Pearl Souq Jewellers' }).click();
  check('Suspend closes the shop', await until(() => sql(`select status from shops where id='${pearl}'`) === 'suspended'));
  await go(nw, app + '/');
  check("a suspended shop's staff are told it's paused", await visible(nw.getByRole('heading', { name: 'Pearl Souq Jewellers is paused' })));
  await o.getByRole('button', { name: 'Reactivate Pearl Souq Jewellers' }).click();
  check('Reactivate opens it again', await until(() => sql(`select status from shops where id='${pearl}'`) === 'active'));
  await go(o, o.url());
  check('status changes show in the activity', await visible(o.getByText('Takara suspended the shop')) && await visible(o.getByText('Takara reactivated the shop')) && await visible(o.getByText('Takara approved the shop')));
  await shot(o, 'admin-shop-status', true);

  // ---------- a salesperson: no report, no website settings, no dashboard
  const sc = await browser.newContext({ ...devices['Pixel 5'] });
  await sc.addInitScript(() => { try { sessionStorage.setItem('souq.splash', '1'); } catch {} });
  const s = await sc.newPage();
  await login(s, '050 000 0002');
  await s.goto(app + '/report');
  check('salesperson: the report sends them to Shop', await until(() => new URL(s.url()).pathname === '/shop'));
  await s.goto(app + '/website');
  check('salesperson: website settings send them to Shop', await until(() => new URL(s.url()).pathname === '/shop'));
  await go(s, app + '/admin');
  check('salesperson: no Takara dashboard', await visible(s.getByText("This page doesn't exist.")));

  // ---------- the demo account
  await go(c, app + '/login');
  check('sign-in page offers the demo number and code', await visible(c.getByText('050 000 0001')) && await visible(c.getByRole('button', { name: 'Use the demo number' })));
  await c.locator('[data-step="2"]').scrollIntoViewIfNeeded();
  check('intro: the 01-04 rail lights the step on screen', await until(async () => (await c.locator('[data-rail]').getAttribute('data-active')) === '2'));
  await go(s, app + '/shop');
  check("other accounts don't get the demo button", (await s.getByRole('button', { name: /demo shop/ }).count()) === 0);
  await go(o, app + '/shop');
  await o.getByRole('button', { name: 'Rebuild the demo shop' }).click();
  await o.waitForURL(app + '/', { timeout: 90000 });
  check('the demo account rebuilds the demo shop in one tap', await until(() => sql("select count(*) from pieces p join shops s on s.id = p.shop_id where s.name = 'Demo Store'") === '10', 60000)
    && sql("select count(*) from shops where name = 'Demo Store'") === '1' && sql("select count(*) from shop_sites where published") === '1');
  check('the rebuilt demo shop is open straight away, marked as the demo', sql("select status || ' ' || is_demo from shops where name = 'Demo Store'") === 'active true');
  await go(c, app + '/site/demo');
  check('its example website still works', await visible(c.getByRole('heading', { name: 'Demo Store' })));
  const demoToken = sql("select public_token from shares s join shops sh on sh.id = s.shop_id where sh.name = 'Demo Store' limit 1");
  await go(c, app + '/s/' + demoToken + '?lang=en');
  check('and so does its Digital tray link', await visible(c.getByText('Demo Store').first()) && (await c.locator('main ul > li h2:not(dialog h2)').count()) === 4);
  check('the demo tray page says it is a sample shop', await visible(c.getByText('Sample shop by Takara')));

  // The demo's team and its second client, Anjali, who opened her tray 7 times and chose 2 pieces.
  check('the demo shop has a team of sample staff', sql("select count(*) from shop_members m join shops s on s.id = m.shop_id where s.name = 'Demo Store'") === '5');
  await go(o, app + '/clients');
  const anjali = o.locator('li', { hasText: 'Anjali Menon' });
  check('client list: Anjali opened her tray 7 times and has an enquiry', await visible(anjali.getByText('Opened 7 times')) && await visible(anjali.getByText('1 enquiry')));
  await anjali.getByRole('link', { name: 'Anjali Menon' }).click();
  await o.waitForURL(/\/clients\/[0-9a-f-]{36}$/);
  check("client page: interest, every open and the new enquiry", await visible(o.getByRole('heading', { name: 'Anjali Menon', level: 1 }))
    && (await o.getByText('Opened your tray').count()) === 7 && await visible(o.getByText('Chose 2 pieces from your tray')) && await visible(o.getByRole('link', { name: 'See their choice' })));
  await o.screenshot({ path: OUT + '/client-page.png', fullPage: true });
  await o.getByRole('link', { name: 'See their choice' }).click();
  await o.waitForURL(/\/trays\/[0-9a-f-]{36}$/);
  const anjaliReply = await o.getByRole('link', { name: 'Reply on WhatsApp' }).getAttribute('href').catch(() => '');
  check("tray page: the client's message, with a WhatsApp reply to her number", await visible(o.getByText('Could I see the bridal set and the jhumkas in person on Saturday?'))
    && anjaliReply.startsWith('https://wa.me/971507654321?text=') && await visible(o.getByRole('link', { name: /^Call/ })), anjaliReply);
  await o.screenshot({ path: OUT + '/tray-message.png', fullPage: true });
  await go(o, app + '/trays');
  check('trays list marks choices that carry a message', await visible(o.locator('main').getByText('Message', { exact: true })));

  // Fatima's tray opens in English; she chooses a piece and adds a message; the shop can reply.
  const fatimaToken = sql("select s.public_token from shares s join clients c on c.id = s.client_id where c.name = 'Fatima Al Mansoori'");
  await go(c, app + '/s/' + fatimaToken);
  check("Fatima's tray opens in English", (await c.locator('div.min-h-dvh[lang]').getAttribute('lang')) === 'en');
  await c.getByRole('button', { name: "I'd like to see this" }).first().click();
  await c.getByRole('button', { name: '+ Add a message for the shop (optional)' }).click();
  await c.getByLabel('Your message for the shop (optional)').fill('Can I come on Friday after 5?');
  await c.getByRole('button', { name: 'Show in the shop' }).click();
  await c.locator('[data-tray-code]').waitFor();
  const fCode = (await c.locator('[data-tray-code]').innerText()).trim();
  check("the client's message is saved with her choice", sql(`select note from site_trays where code='${fCode}'`) === 'Can I come on Friday after 5?');
  await go(o, app + '/trays/' + sql(`select id from site_trays where code='${fCode}'`));
  const fReply = await o.getByRole('link', { name: 'Reply on WhatsApp' }).getAttribute('href').catch(() => '');
  check('the shop sees it and replies on WhatsApp to her number, in English, with the code', await visible(o.getByText('Can I come on Friday after 5?'))
    && fReply.startsWith('https://wa.me/971503845672?text=') && decodeURIComponent(fReply).includes(`tray ${fCode}`), fReply);

  // Before a pitch: the demo shop takes the retailer's name, everywhere, and keeps it when rebuilt.
  check('the Shop tab is called Company', (await o.locator('nav.bottom-nav').innerText()).includes('COMPANY'));
  await go(o, app + '/shop');
  await o.getByLabel('Shop name for this pitch').fill('Al Noor Jewellers');
  await o.getByRole('button', { name: 'Save name' }).click();
  check('renaming the demo shop for a pitch', await visible(o.getByText('Saved.')) && await until(() => sql("select name from shops where is_demo and sku_prefix = 'DS'") === 'Al Noor Jewellers')
    && await visible(o.getByRole('heading', { name: 'Al Noor Jewellers', level: 1 })));
  await o.getByRole('button', { name: 'Rebuild the demo shop' }).click();
  await o.waitForURL(app + '/', { timeout: 90000 });
  check('rebuilding keeps the pitch name', await until(() => sql("select count(*) from pieces p join shops s on s.id = p.shop_id where s.is_demo and s.sku_prefix = 'DS'") === '10', 60000)
    && sql("select name from shops where is_demo and sku_prefix = 'DS'") === 'Al Noor Jewellers');
  await go(o, app + '/shop');
  await o.getByLabel('Shop name for this pitch').fill('Demo Store');
  await o.getByRole('button', { name: 'Save name' }).click();
  check('and back to Demo Store', await until(() => sql("select name from shops where is_demo and sku_prefix = 'DS'") === 'Demo Store'));

  // Sign out from the header, then the demo number lands on the demo shop again.
  await go(o, app + '/');
  await o.getByRole('button', { name: 'Account' }).click();
  await o.getByRole('button', { name: 'Sign out' }).click();
  check('sign out from the header menu goes back to the sign-in page', await until(() => new URL(o.url()).pathname === '/login'));

  check('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
