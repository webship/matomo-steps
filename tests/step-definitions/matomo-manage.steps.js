'use strict';

// Managing the analytics through its own pages: goals (Goals > Manage Goals), websites (Administration > Websites >
// Manage), the privacy setting that masks visitors' IP addresses (Administration > Privacy > Anonymize data), the
// tracking code of a website, and what an account may see. What a scenario adds is removed at its end, each by its
// exact name, and a setting it changes is put back (matomo-helpers.js).

const { When, Then } = require('@cucumber/cucumber');
const shared = require('./web-analytics-shared').sharedKeywords('matomo', require('@cucumber/cucumber'));
const h = require('./matomo-helpers');

const MANAGE_GOALS = (world) => `${h.base(world)}/index.php?module=CoreHome&action=index&idSite=1&period=day&date=yesterday#?idSite=1&period=day&date=yesterday&category=Goals_Goals&subcategory=Goals_ManageGoals`;
const WEBSITES = (world) => `${h.base(world)}/index.php?module=SitesManager&action=index&idSite=1&period=day&date=yesterday`;
const PRIVACY = (world) => `${h.base(world)}/index.php?module=PrivacyManager&action=privacySettings&idSite=1&period=day&date=yesterday`;

// The analytics' form fields read what is typed on each key, 50 ms after the last one (its FieldText and FieldTextarea
// debounce their keydown handler: "because puppeteer types really fast", its source says). A form sent sooner sends
// the old value. That is the one wait of this pack that is a time, not a signal: the field shows nothing when it has
// read the value.
const FIELD_DEBOUNCE = 50;

/** Type into a field of the analytics' forms as a person does, and give the field its time to read the value. */
async function type(locator, value) {
  await locator.click();
  await locator.fill('');
  await locator.pressSequentially(value);
  await locator.page().waitForTimeout(FIELD_DEBOUNCE * 3);
}

/** The analytics' own confirmation dialog: its "Yes", or its password and "Confirm" when it asks to re-authenticate. */
async function confirm(world) {
  const page = world.page;
  const dialog = page.locator('.modal.open').last();
  await dialog.waitFor({ state: 'visible', timeout: h.WAIT.element });
  const password = dialog.locator('input[type=password]');
  if (await password.isVisible().catch(() => false)) {
    const user = h.resolveUser(world, world.maSignedIn || h.settings(world).manager);
    const button = dialog.locator('a.confirm-password-btn, a, button').filter({ hasText: /^\s*Confirm\s*$/i }).first();
    await password.click();
    await password.pressSequentially(user.password);
    // The dialog's own signal: its Confirm is enabled once it has read the password.
    await h.until(async () => (await button.getAttribute('disabled')) === null, h.WAIT.element);
    await button.click();
  } else {
    await dialog.locator('.modal-footer a, .modal-footer button').filter({ hasText: /^\s*Yes\s*$/i }).first().click();
  }
  await dialog.waitFor({ state: 'hidden', timeout: h.WAIT.request }).catch(() => {});
}

/** What a refused goal form says under its fields, as a person sees it; '' when it says nothing. */
async function refusal(page) {
  return page.evaluate(() => [...document.querySelectorAll('.helper-text, .form-errors, .form-help, span, div')]
    .filter((e) => e.children.length === 0 && /^Please specify|^The goal|must be|already/i.test(e.textContent.trim()))
    .filter((e) => (e.checkVisibility ? e.checkVisibility({ checkVisibilityCSS: true, visibilityProperty: true }) : e.offsetParent !== null))
    .map((e) => e.textContent.trim()).join(' '));
}

/** The goal names of the Manage Goals table. */
async function goalNames(page) {
  return page.evaluate(() => [...document.querySelectorAll('table tbody tr')].filter((r) => r.offsetParent !== null && r.querySelector('td'))
    .map((r) => (r.querySelectorAll('td')[1] || {}).textContent || '').map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean));
}

/**
 * Add a goal for visits to pages whose address contains a text (Goals > Manage Goals > Add a new goal); the step waits
 * until the goal is listed. The goal is removed at the end of the scenario.
 *
 * Example #1: When I add the goal "Products page" for visits to pages whose URL contains "products.html"
 * Example #2: When I add the goal "Search page" for visits to pages whose URL contains "search.html"
 * Example #3: And I add the goal "Privacy page" for visits to pages whose URL contains "privacy.html"
 * Example #4: When we add the goal "Products page" for visits to pages whose URL contains "products"
 * Example #5: * I add the goal "Home page" for visits to pages whose URL contains "index.html"
 *
 * Fails with: The goal "Products page" was not added: Please specify a value for 'pattern'.
 * Hint: Only an account with write access to the site adds goals.
 */
When(/^(?:I|we) add the goal "([^"]+)" for visits to pages whose URL contains "([^"]*)"$/, async function (name, pattern) {
  const page = this.page;
  await h.go(page, MANAGE_GOALS(this));
  const add = page.getByRole('button', { name: /add a new goal/i }).or(page.locator('button, a.btn').filter({ hasText: /add a new goal/i })).first();
  if (!(await add.waitFor({ state: 'visible', timeout: h.WAIT.element }).then(() => true).catch(() => false))) throw h.failure(page, 'The Manage Goals page offers no "Add a new goal".', { hint: 'Only an account with write access to the site adds goals.' });
  await add.click();
  await page.locator('#goal_name').waitFor({ state: 'visible', timeout: h.WAIT.element });
  this.maMade.goals.add(name);
  // "Visit a given URL" is the form's own first choice: the pattern is the address's part. The pattern goes in first:
  // the form reads each field as it is typed, and both must read what was typed before the goal is sent.
  const field = page.locator('#pattern');
  const nameField = page.locator('#goal_name');
  if (pattern) await type(field, pattern);
  await type(nameField, name);
  const typed = await h.until(async () => (await nameField.inputValue()) === name && (!pattern || (await field.inputValue()) === pattern), h.WAIT.element);
  if (!typed) throw h.failure(page, `The goal form did not keep what was typed (name "${await nameField.inputValue()}", pattern "${await field.inputValue()}").`, { hint: 'Type slower: SLOW_MO=100.' });
  // The analytics saves the goal, then loads the whole page again with the goals list; a refused form says why under
  // its field instead ("Please specify a value for 'pattern'.").
  await page.locator('input[type=button][value="Add Goal"]').click();
  const outcome = await h.until(async () => {
    if ((await goalNames(page)).includes(name)) return 'listed';
    const said = await refusal(page);
    return said ? `refused: ${said}` : '';
  }, h.WAIT.request);
  if (outcome !== 'listed') {
    throw h.failure(page, `The goal "${name}" was not added${outcome ? `: ${outcome.replace(/^refused: /, '')}` : '.'}`, { hint: 'Only an account with write access to the site adds goals.' });
  }
});

/**
 * Delete a goal from Goals > Manage Goals, confirming the analytics' own question.
 *
 * Example #1: When I delete the goal "Products page"
 * Example #2: When I delete the goal "Search page"
 * Example #3: And I delete the goal "Products page"
 * Example #4: When we delete the goal "Privacy page"
 * Example #5: * I delete the goal "Home page"
 *
 * Fails with: The Manage Goals page lists no goal "Products page" to delete.
 * Hint: Add it first, or check its name.
 */
When(/^(?:I|we) delete the goal "([^"]+)"$/, async function (name) {
  const page = this.page;
  await h.go(page, MANAGE_GOALS(this));
  await h.until(async () => (await goalNames(page)).length > 0, h.WAIT.element);
  const row = page.locator('table tbody tr').filter({ has: page.locator('td', { hasText: new RegExp(`^\\s*${h.escape(name)}\\s*$`) }) }).first();
  if (!(await row.count())) throw h.failure(page, `The Manage Goals page lists no goal "${name}" to delete.`, { hint: 'Add it first, or check its name.' });
  const remove = row.locator('[title="Delete"]').first();
  if (!(await remove.isVisible().catch(() => false))) throw h.failure(page, `The goal "${name}" offers no Delete.`, { hint: 'Only an account with write access to the site deletes goals.' });
  await remove.click();
  await confirm(this);
  await h.settle(page, h.WAIT.request).catch(() => {});
  await h.until(async () => !(await goalNames(page)).includes(name), h.WAIT.element);
});

/**
 * Goals > Manage Goals lists a goal of this name, or does not.
 *
 * Example #1: Then the goals should list "Contact page"
 * Example #2: Then the goals should not list "Products page"
 * Example #3: And the goals should list "Products page"
 * Example #4: Then the goals should list "Contact page"
 * Example #5: * the goals should not list "Search page"
 *
 * Fails with: The goals do not list "Products page"; they list: Contact page
 * Hint: Check the goal's name; the list is the site's, as Goals > Manage Goals shows it.
 */
Then(/^the goals should (not )?list "([^"]+)"$/, async function (not, name) {
  const page = this.page;
  await h.go(page, MANAGE_GOALS(this));
  await h.until(async () => (await goalNames(page)).length > 0, h.WAIT.element);
  const has = (await goalNames(page)).includes(name);
  if (has === Boolean(not)) {
    throw h.failure(page, `The goals ${not ? 'still list' : 'do not list'} "${name}"; they list: ${(await goalNames(page)).join(', ') || 'nothing'}`, { hint: 'Check the goal\'s name; the list is the site\'s, as Goals > Manage Goals shows it.' });
  }
});

/** The websites of Administration > Websites > Manage: [{ name, text }]. */
async function websites(page) {
  return page.evaluate(() => [...document.querySelectorAll('.site.card')].filter((s) => s.offsetParent !== null && s.querySelector('h4')).map((s) => ({
    name: s.querySelector('h4').textContent.replace(/\s+/g, ' ').trim(),
    id: s.getAttribute('idsite'),
  })));
}

// Shared with the other web analytics packs: registered once for all of them, and run for the system the
// site is (web-analytics-shared.js).
{
const { When } = shared;
/**
 * Add a website for a domain (Administration > Websites > Manage > Add a new measurable > Website); the step waits until
 * the analytics says it was created. The website is removed at the end of the scenario.
 *
 * Example #1: When I add the website "Second test site" for the domain "second.example.org"
 * Example #2: When I add the website "Shop" for the domain "shop.example.com"
 * Example #3: And I add the website "Blog" for the domain "blog.example.org"
 * Example #4: When we add the website "Docs" for the domain "docs.example.org"
 * Example #5: * I add the website "Second test site" for the domain "second.example.org"
 *
 * Fails with: The websites page offers no "Add a new measurable".
 * Hint: Only the superuser adds websites.
 */
When(/^(?:I|we) add the website "([^"]+)" for the domain "([^"]+)"$/, async function (name, domain) {
  const page = this.page;
  await h.go(page, WEBSITES(this));
  const add = page.locator('a.btn.addSite').first();
  if (!(await add.waitFor({ state: 'visible', timeout: h.WAIT.element }).then(() => true).catch(() => false))) throw h.failure(page, 'The websites page offers no "Add a new measurable".', { hint: 'Only the superuser adds websites.' });
  await add.click();
  const kind = page.locator('.modal.open button, .modal.open .btn').filter({ hasText: /^\s*Website\s*$/i }).first();
  if (await kind.isVisible({ timeout: h.WAIT.element }).catch(() => false)) await kind.click();
  const form = page.locator('.site.editingSite').first();
  await form.waitFor({ state: 'visible', timeout: h.WAIT.element });
  this.maMade.websites.add(name);
  await type(form.locator('#siteName'), name);
  await type(form.locator('#urls'), `https://${domain.replace(/^https?:\/\//, '')}`);
  await form.locator('input[type=submit], button').filter({ hasText: /^\s*Save\s*$/i }).or(form.locator('input[type=submit][value="Save"]')).first().click();
  const created = await h.until(async () => (await websites(page)).some((s) => s.name === name) && !(await page.locator('.site.editingSite').count()), h.WAIT.request);
  if (!created) throw h.failure(page, `The website "${name}" was not added.`, { hint: 'Check the form\'s messages: a name and a URL are needed.' });
});
}

// Shared with the other web analytics packs: registered once for all of them, and run for the system the
// site is (web-analytics-shared.js).
{
const { When } = shared;
/**
 * Delete a website from Administration > Websites > Manage, confirming with the account's password as the analytics
 * asks (deleting a website deletes its data).
 *
 * Example #1: When I delete the website "Second test site"
 * Example #2: When I delete the website "Shop"
 * Example #3: And I delete the website "Blog"
 * Example #4: When we delete the website "Docs"
 * Example #5: * I delete the website "Second test site"
 *
 * Fails with: The websites page lists no website "Shop" to delete.
 * Hint: Add it first, or check its name.
 */
When(/^(?:I|we) delete the website "([^"]+)"$/, async function (name) {
  const page = this.page;
  await h.go(page, WEBSITES(this));
  const card = page.locator('.site.card').filter({ has: page.locator('h4', { hasText: new RegExp(`^\\s*${h.escape(name)}\\s*$`) }) }).first();
  if (!(await card.count())) throw h.failure(page, `The websites page lists no website "${name}" to delete.`, { hint: 'Add it first, or check its name.' });
  await card.locator('[title="Delete"]').first().click();
  await confirm(this);
  await h.until(async () => !(await websites(page)).some((s) => s.name === name), h.WAIT.request);
});
}

// Shared with the other web analytics packs: registered once for all of them, and run for the system the
// site is (web-analytics-shared.js).
{
const { Then } = shared;
/**
 * Administration > Websites > Manage lists a website of this name, or does not.
 *
 * Example #1: Then the web analytics should list the website "Webship test site"
 * Example #2: Then the web analytics should not list the website "Second test site"
 * Example #3: And the web analytics should list the website "Second test site"
 * Example #4: Then the web analytics should list the website "Webship test site"
 * Example #5: * the web analytics should not list the website "Shop"
 *
 * Fails with: The web analytics does not list the website "Shop"; it lists: Webship test site
 * Hint: Check the name; an account sees the websites it may manage there.
 */
Then(/^the web analytics should (not )?list the website "([^"]+)"$/, async function (not, name) {
  const page = this.page;
  await h.go(page, WEBSITES(this));
  await h.until(async () => (await websites(page)).length > 0, h.WAIT.element);
  const names = (await websites(page)).map((s) => s.name);
  const has = names.includes(name);
  if (has === Boolean(not)) throw h.failure(page, `The web analytics ${not ? 'still lists' : 'does not list'} the website "${name}"; it lists: ${names.join(', ') || 'none'}`, { hint: 'Check the name; an account sees the websites it may manage there.' });
});
}

// Shared with the other web analytics packs: registered once for all of them, and run for the system the
// site is (web-analytics-shared.js).
{
const { Then } = shared;
/**
 * The tracking code the analytics gives for a website (Administration > Websites > Tracking Code) loads its tracker
 * from this site, for that website's id.
 *
 * Example #1: Then the tracking code of the website "Webship test site" should load the tracker
 * Example #2: And the tracking code of the website "Webship test site" should load the tracker
 * Example #3: Then the tracking code of the website "Second test site" should load the tracker
 * Example #4: And the tracking code of the website "Second test site" should load the tracker
 * Example #5: * the tracking code of the website "Webship test site" should load the tracker
 *
 * Fails with: The tracking code of the website "Shop" does not load the tracker: no website of that name.
 * Hint: Check the website's name as Administration > Websites shows it.
 */
Then(/^the tracking code of the website "([^"]+)" should load the tracker$/, async function (name) {
  const page = this.page;
  await h.go(page, WEBSITES(this));
  await h.until(async () => (await websites(page)).length > 0, h.WAIT.element);
  const site = (await websites(page)).find((s) => s.name === name);
  if (!site) throw h.failure(page, `The tracking code of the website "${name}" does not load the tracker: no website of that name.`, { hint: 'Check the website\'s name as Administration > Websites shows it.' });
  const id = site.id;
  await h.go(page, `${h.base(this)}/index.php?module=CoreAdminHome&action=trackingCodeGenerator&idSite=${id}&period=day&date=yesterday`);
  const code = await h.until(async () => {
    const t = await page.evaluate(() => [...document.querySelectorAll('pre')].filter((p) => p.offsetParent !== null).map((p) => p.textContent).find((x) => /_paq/.test(x)) || '');
    return t && t.includes(`'setSiteId', '${id}'`) ? t : '';
  }, h.WAIT.request);
  const host = new URL(h.base(this)).host;
  const wrong = [];
  if (!code) wrong.push(`no tracking code for the id ${id}`);
  else {
    if (!code.includes(`//${host}/`)) wrong.push(`the tracker's address is not this site (${host})`);
    if (!/setTrackerUrl/.test(code) || !/g\.src=u\+'[a-z]+\.js'/.test(code)) wrong.push('it neither sets the tracker\'s address nor loads its script');
  }
  if (wrong.length) throw h.failure(page, `The tracking code of the website "${name}" does not load the tracker: ${wrong.join('; ')}.`, { hint: 'Read Administration > Websites > Tracking Code for that website.' });
});
}

/** The IP mask chosen on the privacy page (bytes, 4 for "Fully mask"), or null when anonymisation is off. */
async function ipMask(page) {
  return page.evaluate(() => {
    const on = [...document.querySelectorAll('input[type=checkbox][id^="anonymizeIpSettings"]')].find((c) => c.offsetParent !== null || c.closest('label'));
    if (on && !on.checked) return null;
    const r = [...document.querySelectorAll('input[type=radio][id^="maskLength"]')].find((x) => x.checked);
    return r ? Number(r.value) : null;
  });
}

/**
 * The analytics masks this many bytes of visitors' IP addresses (Administration > Privacy > Anonymize data), 4 being
 * the whole address.
 *
 * Example #1: Then visitors' IP addresses should be masked by 2 bytes
 * Example #2: Then visitors' IP addresses should be masked by 3 bytes
 * Example #3: And visitors' IP addresses should be masked by 2 bytes
 * Example #4: Then visitors' IP addresses should be masked by 1 byte
 * Example #5: * visitors' IP addresses should be masked by 4 bytes
 *
 * Fails with: Visitors' IP addresses are masked by 3 bytes, not 2.
 * Hint: Read Administration > Privacy > Anonymize data; only the superuser sees it.
 */
Then(/^visitors' IP addresses should be masked by ([1-4]) bytes?$/, async function (bytes) {
  const page = this.page;
  await h.go(page, PRIVACY(this));
  const got = await h.until(() => ipMask(page), h.WAIT.element);
  if (got !== Number(bytes)) throw h.failure(page, got === null || got === undefined ? 'Visitors\' IP addresses are not masked at all.' : `Visitors' IP addresses are masked by ${got} bytes, not ${bytes}.`, { hint: 'Read Administration > Privacy > Anonymize data; only the superuser sees it.' });
});

/**
 * Mask this many bytes of visitors' IP addresses (Administration > Privacy > Anonymize data), and save; the step waits
 * until the analytics says the settings were updated. The setting found is put back at the end of the scenario.
 *
 * Example #1: When I mask 3 bytes of visitors' IP addresses
 * Example #2: When I mask 2 bytes of visitors' IP addresses
 * Example #3: And I mask 1 byte of visitors' IP addresses
 * Example #4: When we mask 4 bytes of visitors' IP addresses
 * Example #5: * I mask 3 bytes of visitors' IP addresses
 *
 * Fails with: The privacy settings were not saved: the analytics did not say "Settings updated.".
 * Hint: Only the superuser changes them.
 */
When(/^(?:I|we) mask ([1-4]) bytes? of visitors' IP addresses$/, async function (bytes) {
  const page = this.page;
  await h.go(page, PRIVACY(this));
  const found = await h.until(() => ipMask(page), h.WAIT.element);
  if (this.maMade.ipMask === null && found) this.maMade.ipMask = found;
  const card = page.locator('.card, .contentBlock').filter({ has: page.locator('h2', { hasText: 'Anonymize Tracking Data' }) }).first();
  const choice = bytes === '4' ? /^\s*Fully mask IP address/ : new RegExp(`^\\s*${bytes} byte\\(s\\)`);
  await card.locator('label').filter({ hasText: choice }).first().click();
  await card.getByRole('button', { name: 'Save' }).or(card.locator('input[type=button][value="Save"]')).first().click();
  if (await page.locator('.modal.open input[type=password]').isVisible({ timeout: 2000 }).catch(() => false)) await confirm(this);
  const saved = await h.until(async () => (await page.locator('.notification').filter({ visible: true }).filter({ hasText: 'Settings updated.' }).count()) > 0, h.WAIT.request);
  if (!saved) throw h.failure(page, 'The privacy settings were not saved: the analytics did not say "Settings updated.".', { hint: 'Only the superuser changes them.' });
});

// Shared with the other web analytics packs: registered once for all of them, and run for the system the
// site is (web-analytics-shared.js).
{
const { Then } = shared;
/**
 * The analytics offers this item to the signed-in account, or does not: a menu entry, a link or a button of the page
 * shown, by its text ("Manage Goals", "Add a new goal", "Administration" …).
 *
 * Example #1: Then the web analytics should offer "Manage Goals"
 * Example #2: Then the web analytics should not offer "Add a new goal"
 * Example #3: And the web analytics should not offer "Add a new measurable"
 * Example #4: Then the web analytics should offer "Visits Log"
 * Example #5: * the web analytics should not offer "Manage Goals"
 *
 * Fails with: The web analytics offers "Add a new goal" to this account, as it should not.
 * Hint: Check what the account may do on the site: view, write or admin access.
 */
Then(/^the web analytics should (not )?offer "([^"]+)"$/, async function (not, label) {
  const page = this.page;
  const items = page.locator('a, button, input[type=button], input[type=submit]').filter({ visible: true }).filter({ hasText: new RegExp(`^\\s*${h.escape(label)}\\s*$`, 'i') });
  const inputs = page.locator(`input[type=button][value="${label.replace(/"/g, '\\"')}"], input[type=submit][value="${label.replace(/"/g, '\\"')}"]`).filter({ visible: true });
  const count = async () => (await items.count()) + (await inputs.count());
  const ok = not ? (await count()) === 0 : await h.until(async () => (await count()) > 0, h.WAIT.element);
  if (!ok) throw h.failure(page, not ? `The web analytics offers "${label}" to this account, as it should not.` : `The web analytics does not offer "${label}" here.`, { hint: 'Check what the account may do on the site: view, write or admin access.' });
});
}
