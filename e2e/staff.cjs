// Who looks after what in the shop: an owner gives a salesperson a section on /team/[id], the
// piece page names the responsible person, customers' choices on /trays show who they're for,
// and a salesperson sees no assign controls. Shop-internal only.
// Starts from the demo seed (owner 050 000 0001, salesperson 050 000 0002); clears any sections
// and piece assignments the seed made, so the checks don't depend on the demo team.
const { sql, visible, until } = require('./lib.cjs');
const { chromium, devices } = require('playwright');
const { execFileSync } = require('child_process');
const path = require('path');
const OUT = process.argv[3];
const app = 'http://localhost:3000';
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
  const owner = sql("select id from auth.users where phone='971500000001'");
  const sales = sql("select id from auth.users where phone='971500000002'");
  const pieceId = (name) => sql(`select id from pieces where shop_id='${shop}' and name='${name.replace(/'/g, "''")}'`);
  const ring = pieceId('Solitaire cocktail ring');
  const bangle = pieceId('Twisted rope kada');
  const earrings = pieceId('Floral jhumka earrings');

  // A known starting point: named people, nobody looking after anything, the owner added the ring.
  sql(`insert into shop_members (shop_id, user_id, role) values ('${shop}', '${sales}', 'salesperson') on conflict do nothing`);
  sql(`update profiles set display_name='Khalid' where user_id='${owner}'`);
  sql(`update profiles set display_name='Meera' where user_id='${sales}'`);
  sql(`delete from shop_sections where shop_id='${shop}'`);
  sql(`update pieces set assigned_to=null where shop_id='${shop}'`);
  sql(`set session_replication_role = replica; update pieces set created_by='${owner}' where id='${ring}'`); // created_by is fixed by a trigger; the test sets it directly
  // Two fresh customers' choices: one with the ring, one with only the earrings.
  sql(`delete from site_trays where shop_id='${shop}' and code in ('RNGQ22','ERQZ33')`);
  const ringTray = sql(`insert into site_trays (shop_id, code, piece_ids, channel) values ('${shop}', 'RNGQ22', array['${ring}']::uuid[], 'whatsapp') returning id`).split('\n')[0];
  sql(`insert into site_trays (shop_id, code, piece_ids, channel) values ('${shop}', 'ERQZ33', array['${earrings}']::uuid[], 'in_store')`);
  const unsoldRings = Number(sql(`select count(*) from pieces where shop_id='${shop}' and category='Ring' and status<>'sold'`));
  const ringsText = unsoldRings === 1 ? 'Responsible for 1 piece' : `Responsible for ${unsoldRings} pieces`;

  const browser = await chromium.launch();
  const errors = [];

  // ---------- the owner gives Meera the Rings section
  const oc = await browser.newContext({ ...devices['Pixel 5'] });
  const o = await oc.newPage();
  o.on('pageerror', (e) => errors.push('owner at ' + o.url() + ': ' + e.message.slice(0, 120)));
  await login(o, '050 000 0001');
  await go(o, app + '/team');
  const meeraCard = o.getByRole('link', { name: /Meera/ });
  check('team page: Meera looks after nothing yet', await visible(meeraCard) && /Responsible for 0 pieces/.test(await meeraCard.innerText()), (await meeraCard.innerText().catch(() => '')).replace(/\n/g, ' | '));
  await meeraCard.click();
  await o.waitForURL(`${app}/team/${sales}`);
  await o.waitForLoadState('networkidle');
  check('member page: name and role', await visible(o.getByRole('heading', { level: 1, name: /Meera/ })) && await visible(o.getByText('Salesperson').first()));
  check('owner sees one switch per category', (await o.getByRole('switch').count()) === 9);
  await o.getByRole('switch', { name: 'Ring', exact: true }).check();
  check('owner assigns the Rings section to Meera', await until(() => sql(`select user_id from shop_sections where shop_id='${shop}' and category='Ring'`) === sales));
  await go(o, `${app}/team/${sales}`);
  check('the switch is still on after a reload', await o.getByRole('switch', { name: 'Ring', exact: true }).isChecked());
  check("her pieces: the ring, not the sold signet ring", await visible(o.getByRole('link', { name: /Solitaire cocktail ring/ })) && (await o.getByRole('link', { name: /Men's signet ring/ }).count()) === 0);
  check('enquiries for her: the choice with the ring, marked new', await visible(o.locator(`a[href="/trays/${ringTray}"]`)) && /New/i.test(await o.locator(`a[href="/trays/${ringTray}"]`).innerText()));
  check('the choice with only earrings is not hers', (await o.getByRole('link', { name: /ERQZ33/ }).count()) === 0);
  await shot(o, 'member-owner', true);
  await go(o, app + '/team');
  const card = o.getByRole('link', { name: /Meera/ });
  check('team card: Ring chip and piece count', /Ring/.test(await card.innerText()) && (await card.innerText()).includes(ringsText), (await card.innerText()).replace(/\n/g, ' | '));
  await shot(o, 'team');

  // ---------- piece page: who is responsible, who added it
  await go(o, `${app}/p/${ring}`);
  const select = o.getByRole('combobox', { name: 'Responsible' });
  check('piece page: the owner can choose who is responsible, defaulting to the section', await visible(select) && /Section default \(Meera\)/.test(await select.locator('option:checked').innerText()));
  check('piece page: added by', await visible(o.getByText(/Added by Khalid/)));
  await shot(o, 'piece-owner', true);
  await go(o, `${app}/p/${bangle}`);
  await o.getByRole('combobox', { name: 'Responsible' }).selectOption({ label: 'Meera' });
  await o.getByText('Saved.').waitFor();
  check('owner gives a single piece (the bangle) to Meera', sql(`select assigned_to from pieces where id='${bangle}'`) === sales);

  // ---------- customers' choices show who they're for
  await go(o, app + '/trays');
  const row = o.locator(`a[href="/trays/${ringTray}"]`);
  check('a customer choice on /trays shows "For Meera"', await visible(row) && (await row.innerText()).includes('For Meera'), (await row.innerText().catch(() => '')).replace(/\n/g, ' | '));
  await shot(o, 'trays-owner', true);
  await go(o, `${app}/trays/${ringTray}`);
  check('and on the choice itself', await visible(o.getByText('For Meera').first()));

  // ---------- the salesperson: her own pieces and choices, no assign controls
  const sc = await browser.newContext({ ...devices['Pixel 5'] });
  const s = await sc.newPage();
  s.on('pageerror', (e) => errors.push('salesperson at ' + s.url() + ': ' + e.message.slice(0, 120)));
  await login(s, '050 000 0002');
  await go(s, `${app}/team/${sales}`);
  check('salesperson: her sections shown, no switches', await visible(s.getByText('Ring', { exact: true }).first()) && (await s.getByRole('switch').count()) === 0);
  check('salesperson: headings speak to her', await visible(s.getByRole('heading', { name: "Pieces you're responsible for" })));
  await go(s, `${app}/p/${ring}`);
  check('salesperson: piece page names the responsible person without a select', await visible(s.getByText(/Responsible: Meera \(you\)/)) && (await s.getByRole('combobox', { name: 'Responsible' }).count()) === 0);
  await go(s, `${app}/p/${ring}/edit`);
  check('salesperson: no Responsible on the edit page either', (await s.getByLabel('Responsible').count()) === 0);
  await go(s, app + '/trays');
  check('salesperson: the ring choice is "For you"', (await s.locator(`a[href="/trays/${ringTray}"]`).innerText()).includes('For you'));
  await s.getByRole('link', { name: 'For you', exact: true }).click();
  await s.waitForURL(/\/trays\?for=me$/);
  await s.waitForLoadState('networkidle');
  check('"For you" lists only choices with her pieces', await visible(s.locator(`a[href="/trays/${ringTray}"]`)) && (await s.getByRole('link', { name: /ERQZ33/ }).count()) === 0);
  check('the filter shows which view is on', (await s.getByRole('link', { name: 'For you', exact: true }).getAttribute('aria-current')) === 'page');
  await shot(s, 'trays-for-me', true);

  // ---------- Arabic: the same, right-to-left
  await sc.addCookies([{ name: 'lang', value: 'ar', url: app }]);
  await go(s, `${app}/team/${sales}`);
  check('Arabic member page is right-to-left', (await s.locator('html').getAttribute('dir')) === 'rtl');
  await shot(s, 'member-ar', true);

  check('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
