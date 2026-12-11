// Contact Takara: shop staff write to Takara's team, Takara admins answer in the dashboard.
// Starts from an empty database (no seed): an open shop (050 000 0001), a Takara admin with no
// shop (050 000 0002) and a shop waiting for approval (050 000 0003).
const { sql, visible, until, createShop } = require('./lib.cjs');
const { chromium, devices } = require('playwright');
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
const section = (p, heading) => p.locator('section', { has: p.getByRole('heading', { name: heading }) });

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const newPage = async (who) => {
    const ctx = await browser.newContext({ ...devices['Pixel 5'] });
    await ctx.addInitScript(() => { try { sessionStorage.setItem('souq.splash', '1'); } catch {} });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(`${who} at ${p.url()}: ${e.message.slice(0, 160)}`));
    return p;
  };

  // ---------- a shop owner writes to Takara
  const o = await newPage('owner');
  await login(o, '050 000 0001');
  await createShop(o, 'Noor Jewellers', app);
  const shop = sql("select id from shops where name = 'Noor Jewellers'");
  await go(o, app + '/shop');
  await o.locator('main').getByRole('link', { name: /^Contact Takara/ }).click();
  await o.waitForURL(app + '/contact');
  check('the Shop page opens Contact Takara', await visible(o.getByRole('heading', { name: 'Contact Takara', level: 1 })));
  check('it explains what it is for, and has nothing in it yet', await visible(o.getByText(/Ask for a change to your website, report a problem, or ask a question/)) && await visible(o.getByText('No messages yet')));
  check('the Company tab stays current on phones', /COMPANY/i.test(await o.locator('nav.bottom-nav a[aria-current="page"]').innerText()));
  await shot(o, 'contact-empty', true);

  await o.getByRole('button', { name: 'Send', exact: true }).click();
  check('sending nothing says what to do', await visible(o.getByRole('alert').filter({ hasText: 'Write your message first.' })));
  const chip = o.getByRole('button', { name: 'Change to my website', exact: true });
  await chip.click();
  check('topics are toggle buttons', (await chip.getAttribute('aria-pressed')) === 'true');
  const ask = 'Please add our Ramadan opening hours to the website.';
  await o.getByLabel('Your message').fill(ask);
  await o.getByRole('button', { name: 'Send', exact: true }).click();
  const mine = o.locator('main ol > li', { hasText: ask });
  check('the message shows in the conversation with its topic', await visible(mine, 15000) && (await mine.innerText()).includes('Change to my website'));
  check('the box is empty again and the topic cleared', (await o.getByLabel('Your message').inputValue()) === '' && (await chip.getAttribute('aria-pressed')) === 'false');
  check('saved for the shop, as from the shop, with its topic', sql(`select topic || ' ' || from_takara from support_messages where shop_id = '${shop}'`) === 'website false');
  await shot(o, 'contact-sent', true);
  // Leave the page, or its refresh would read Takara's answer before the owner gets to see the dot.
  await go(o, app + '/shop');

  // ---------- Takara's dashboard: the inbox and Needs attention
  const a = await newPage('admin');
  await login(a, '050 000 0002');
  sql("insert into platform_admins (user_id) select id from auth.users where phone like '%500000002' on conflict do nothing");
  await go(a, app + '/admin');
  const msgLink = a.getByRole('link', { name: /^Messages \(1 waiting\)$/i });
  check('the dashboard links to Messages, 1 waiting', await visible(msgLink, 15000));
  const att = await section(a, 'Needs attention').innerText();
  check('Needs attention: a message waiting for a reply', /Noor Jewellers: Messages waiting for a reply: 1/.test(att), att.replace(/\n/g, ' | '));
  check('which opens the conversation', (await a.getByRole('link', { name: /Noor Jewellers: Messages waiting/ }).getAttribute('href')) === `/admin/messages/${shop}`);
  check("the shops table flags it", await visible(a.locator('table').getByText('Messages waiting')));
  await shot(a, 'admin-attention', true);
  await msgLink.click();
  await a.waitForURL(app + '/admin/messages');
  const row = a.getByRole('link', { name: /Noor Jewellers/ });
  await row.waitFor({ timeout: 15000 });
  const rowText = await row.innerText();
  check('the inbox shows the shop, "1 waiting" and the message', /1 waiting/i.test(rowText) && rowText.includes('Ramadan opening hours'), rowText.replace(/\n/g, ' | '));
  await shot(a, 'admin-inbox', true);
  await row.click();
  await a.waitForURL(`${app}/admin/messages/${shop}`);
  check('the conversation shows the message and its topic', await visible(a.locator('main ol > li', { hasText: ask }).filter({ hasText: 'Change to my website' }), 15000));
  check('opening it marks it read for Takara', await until(() => sql(`select takara_read_at is not null from support_reads where shop_id = '${shop}'`) === 't'));
  await a.getByRole('button', { name: 'Send reply' }).click();
  check('an empty reply says what to do', await visible(a.getByRole('alert').filter({ hasText: 'Write your message first.' })));
  const answer = 'Done: your website now shows the Ramadan hours.';
  await a.getByLabel('Reply to Noor Jewellers').fill(answer);
  await a.getByRole('button', { name: 'Send reply' }).click();
  const theirs = a.locator('main ol > li', { hasText: answer });
  check('the reply shows in the conversation, labelled Takara', await visible(theirs, 15000) && (await theirs.innerText()).includes('Takara'));
  check('saved as from Takara', sql(`select count(*) from support_messages where shop_id = '${shop}' and from_takara`) === '1');
  check('the reply box is empty again', (await a.getByLabel('Reply to Noor Jewellers').inputValue()) === '');
  await shot(a, 'admin-thread', true);
  await go(a, app + '/admin');
  check('answered: nothing waiting any more', await visible(a.getByRole('link', { name: /^Messages$/i })) && !(await section(a, 'Needs attention').innerText()).includes('Messages waiting'));

  // ---------- the owner sees the answer
  await go(o, app + '/shop');
  check('a dot on the Shop tab for the unread answer', (await o.locator('nav.bottom-nav').getByText('New message from Takara').count()) === 1);
  await o.getByRole('button', { name: 'Account' }).click();
  const menuLink = o.locator('header').getByRole('link', { name: /Contact Takara/ });
  check('the account menu shows 1 unread', await visible(menuLink) && /1/.test(await menuLink.innerText()), await menuLink.innerText().catch(() => ''));
  await shot(o, 'account-unread');
  await menuLink.click();
  await o.waitForURL(app + '/contact');
  await o.waitForLoadState('networkidle');
  const reply = o.locator('main ol > li', { hasText: answer });
  check("the owner sees Takara's answer, labelled Takara", await visible(reply, 15000) && (await reply.innerText()).includes('Takara'));
  check('opening Contact Takara marks it read', sql(`select (r.shop_read_at >= max(m.created_at))::text from support_reads r join support_messages m on m.shop_id = r.shop_id where r.shop_id = '${shop}' group by r.shop_read_at`) === 'true');
  await o.getByRole('button', { name: 'Account' }).click();
  check('the unread badge has cleared', !/\d/.test(await o.locator('header').getByRole('link', { name: /Contact Takara/ }).innerText()));
  check('and so has the Shop tab dot', (await o.locator('nav.bottom-nav').getByText('New message from Takara').count()) === 0);
  await o.keyboard.press('Escape');
  await shot(o, 'contact-answered', true);

  // An open page picks up new answers by itself (it refreshes every 20 s while on screen).
  const more = 'One more thing: send us the new shop photo when you can.';
  await go(a, `${app}/admin/messages/${shop}`);
  await a.getByLabel('Reply to Noor Jewellers').fill(more);
  await a.getByRole('button', { name: 'Send reply' }).click();
  await a.locator('main ol > li', { hasText: more }).waitFor({ timeout: 15000 });
  check('a new answer appears on the open page without reloading', await visible(o.locator('main ol > li', { hasText: more }), 35000));

  // Too many messages in an hour: a friendly error, and the text is kept.
  sql(`insert into support_messages (shop_id, author_id, from_takara, body) select '${shop}', null, false, 'x' from generate_series(1, 30)`);
  await go(o, app + '/contact');
  const extra = 'Are you there?';
  await o.getByLabel('Your message').fill(extra);
  await o.getByRole('button', { name: 'Send', exact: true }).click();
  check('over 30 messages an hour: asked to wait', await visible(o.getByRole('alert').filter({ hasText: /sent a lot of messages in the last hour/ }), 15000));
  check('and the message stays in the box', (await o.getByLabel('Your message').inputValue()) === extra);

  // ---------- a shop waiting for approval can write too
  const w = await newPage('waiting');
  await login(w, '050 000 0003');
  await w.getByLabel('Shop name').fill('Pearl Souq Jewellers');
  await w.getByRole('button', { name: 'Create shop' }).click();
  await w.getByRole('heading', { name: 'Pearl Souq Jewellers is waiting for approval' }).waitFor({ timeout: 15000 });
  const pearl = sql("select id from shops where name = 'Pearl Souq Jewellers'");
  const wLink = w.getByRole('link', { name: /Message Takara/ });
  check('the waiting screen has "Message Takara"', (await wLink.getAttribute('href')) === `/contact?shop=${pearl}`);
  await shot(w, 'waiting-link', true);
  await wLink.click();
  await w.waitForURL(/\/contact\?shop=/);
  check("a waiting shop's owner can open Contact Takara", await visible(w.getByRole('heading', { name: 'Contact Takara', level: 1 })) && await visible(w.getByText('For Pearl Souq Jewellers')));
  check("without the app's header and tabs (the shop isn't open yet)", (await w.locator('nav.bottom-nav').count()) === 0);
  await w.getByRole('button', { name: 'Question', exact: true }).click();
  await w.getByLabel('Your message').fill('When will my shop be approved?');
  await w.getByRole('button', { name: 'Send', exact: true }).click();
  check('and send a message', await visible(w.locator('main ol > li', { hasText: 'When will my shop be approved?' }), 15000)
    && sql(`select count(*) || ' ' || min(topic) from support_messages where shop_id = '${pearl}'`) === '1 question');
  await shot(w, 'waiting-contact', true);
  await go(w, app + '/contact?shop=' + shop);
  check("another shop's conversation can't be opened", await visible(w.getByText('For Pearl Souq Jewellers')) && !(await w.locator('main').innerText()).includes('Ramadan'));
  // Off the conversation, so its refresh doesn't read Takara's answer before the dot is checked.
  await go(w, app + '/welcome');

  await go(a, app + '/admin/messages');
  const pearlRow = await a.getByRole('link', { name: /Pearl Souq Jewellers/ }).innerText();
  check("it reaches Takara's inbox, waiting", /1 waiting/i.test(pearlRow) && pearlRow.includes('When will my shop be approved?'), pearlRow.replace(/\n/g, ' | '));
  await go(a, app + '/admin');
  check('and Needs attention, though the shop is still waiting for approval', /Pearl Souq Jewellers: Messages waiting for a reply: 1/.test(await section(a, 'Needs attention').innerText()));
  await go(a, `${app}/admin/messages/${pearl}`);
  await a.getByLabel('Reply to Pearl Souq Jewellers').fill('We will call you today to set it up.');
  await a.getByRole('button', { name: 'Send reply' }).click();
  await a.locator('main ol > li', { hasText: 'We will call you today' }).waitFor({ timeout: 15000 });
  await go(w, app + '/welcome');
  check('the waiting screen shows the new answer', /1 new/.test(await w.getByRole('link', { name: /Message Takara/ }).innerText()));
  await w.getByRole('link', { name: /Message Takara/ }).click();
  check('and Contact Takara shows it', await visible(w.locator('main ol > li', { hasText: 'We will call you today' }).filter({ hasText: 'Takara' }), 15000));

  check('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
