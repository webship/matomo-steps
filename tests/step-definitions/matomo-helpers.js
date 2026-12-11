'use strict';

// Shared helpers for the step files of this pack.
//
// Not a step file: it registers no step definitions, only hooks: one that notes every request a page sends (for "no
// outside requests"), and one that removes at the end of a scenario what the scenario made (goals, websites), each by
// its exact name, and puts back the privacy setting a scenario changed. It holds what the steps share, and what a
// project can require for steps of its own: the settings (worldParameters), the users registry, signing in with a
// session kept per account, the waits on the analytics' own signals, and the masking of every secret.
//
// The waits: a page of the analytics loads its reports through its own request queue (`globalAjaxQueue`, whose
// `active` count is 0 when every request has come back) and shows its loading sign (`.loadingPiwik`) meanwhile. A
// step waits until both are done, never on the clock.

const { Before, After } = require('@cucumber/cucumber');
const webship = require('webship-js/tests/step-definitions/webship');

// The scenario that runs now: a failure's whole text is masked.
let current = null;

// The budgets of the waits (milliseconds): each is a ceiling, not a pause.
// The step timeout is webship-js's (45 s): a step's waits stay well within it.
const WAIT = { element: 10000, request: 20000, page: 30000 };

// The sessions of the accounts, by handle, for the run: an account goes through the sign-in form once, and its
// session's cookies are put back after that.
const sessions = new Map();

/** webship-js's failure, its whole message masked. */
function failure(page, message, options) {
  const e = webship.failure(page, message, options);
  if (current && e && e.message) e.message = hide(current, e.message);
  return e;
}

/** webship-js's friendly error (a mistake in the feature or the configuration), its whole message masked. */
function friendly(options) {
  const e = webship.friendly(options);
  if (current && e && e.message) e.message = hide(current, e.message);
  return e;
}

/** Every secret taken out of a text: the passwords of the registry and the page's API token. */
function hide(world, text) {
  let out = String(text === undefined || text === null ? '' : text);
  for (const s of (world && world.maSecrets) || []) if (s && s.length >= 6) out = out.split(s).join('…');
  return out.replace(/(token_auth=)[0-9a-f]{16,}/gi, '$1…');
}

/** The site's address, the launch URL of cucumber.js, without a trailing slash. */
function base(world) {
  const url = (world.parameters && world.parameters.launchUrl) || '';
  if (!url) throw friendly({ message: 'No launch URL is set, so the web analytics has no address.', hint: 'Set worldParameters.launchUrl in cucumber.js, or LAUNCH_URL in the environment.' });
  return String(url).replace(/\/+$/, '');
}

/**
 * The settings of the pack in worldParameters: `site` (the name of the website the reports are about, "Webship test
 * site" by default), `testPages` (the address of the test pages that carry the tracking code, "/webship-test/" by
 * default) and `manager` (the handle of the users registry that removes what a scenario made, "administrator").
 */
function settings(world) {
  const p = world.parameters || {};
  return {
    site: p.site || 'Webship test site',
    testPages: p.testPages || '/webship-test/',
    manager: p.manager || 'administrator',
  };
}

/** An account of the users registry (worldParameters.users) by its handle; its password is noted as a secret. */
function resolveUser(world, handle) {
  const users = (world.parameters && world.parameters.users) || {};
  const user = users[handle];
  if (!user) {
    throw friendly({ message: `The users registry has no account "${handle}".`, hint: `Add it to worldParameters.users in cucumber.js; it has ${Object.keys(users).map((u) => `"${u}"`).join(', ') || 'none'}.` });
  }
  if (!user.username || !user.password) throw friendly({ message: `The account "${handle}" of the users registry has no username or password.`, hint: 'Give it both in worldParameters.users.' });
  if (!world.maSecrets.includes(user.password)) world.maSecrets.push(user.password);
  return user;
}

/** Escape a text for a regular expression. */
function escape(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Wait until fn() gives a truthy value (polled every 100 ms within the budget); returns the last value. */
async function until(fn, budget = WAIT.element) {
  const end = Date.now() + budget;
  let value;
  for (;;) {
    try { value = await fn(); } catch (e) { value = undefined; }
    if (value || Date.now() > end) return value;
    await new Promise((r) => setTimeout(r, 100));
  }
}

/** A page's or an element's text, its whitespace folded. */
async function text(locator) {
  return (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
}

/**
 * Wait until the analytics' page has settled: the document loaded, its request queue empty and no loading sign shown,
 * twice in a row (a report that loads another one starts a new request right after the first comes back).
 */
async function settle(page, budget = WAIT.page) {
  await page.waitForLoadState('load', { timeout: budget }).catch(() => {});
  let quiet = 0;
  const done = await until(async () => {
    const busy = await page.evaluate(() => {
      const queue = typeof window.globalAjaxQueue !== 'undefined' ? window.globalAjaxQueue.active : 0;
      // A loading sign a person sees (the page keeps hidden ones, visibility: hidden, in place).
      const seen = (e) => (e.checkVisibility ? e.checkVisibility({ checkVisibilityCSS: true, visibilityProperty: true }) : e.offsetParent !== null);
      const loading = [...document.querySelectorAll('.loadingPiwik, .loadingSegment')].some(seen);
      return queue > 0 || loading;
    }).catch(() => true);
    quiet = busy ? 0 : quiet + 1;
    return quiet >= 2;
  }, budget);
  if (!done) throw failure(page, 'The analytics\' page kept loading its reports.', { hint: 'A report may be too large, or the site slow: open the page in a browser and look at what keeps loading.' });
}

/** Open an address of the site and wait until its page has settled. */
async function go(page, url) {
  for (let i = 0; ; i += 1) {
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: WAIT.page });
      break;
    } catch (e) {
      // A redirect of the site's own (the sign-in page sends on) cuts the first navigation short.
      if (i >= 2 || !/ERR_ABORTED|interrupted/i.test(e.message)) throw e;
    }
  }
  await settle(page);
  await closeAnnouncements(page);
}

// What the analytics shows over its pages after a sign-in: the "what's new" popup.
const ANNOUNCEMENT = '.ui-dialog.what-is-new-popup';

/**
 * Close what the analytics shows over its pages after a sign-in: the "what's new" popup, with its own Close button (as
 * "Remind me later" does, nothing is stored for the account). A notification about the server (its PHP version) stays:
 * it covers nothing a step needs.
 */
async function closeAnnouncements(page) {
  const popup = page.locator(ANNOUNCEMENT).first();
  if (await popup.isVisible().catch(() => false)) {
    await popup.locator('.ui-dialog-titlebar-close').first().click().catch(() => {});
    await popup.waitFor({ state: 'hidden', timeout: WAIT.element }).catch(() => {});
  }
}

/** Close the "what's new" popup whenever it opens over an element a step works with (Playwright calls this then). */
function watchAnnouncements(page) {
  if (!page || page.maWatching || typeof page.addLocatorHandler !== 'function') return;
  page.maWatching = true;
  page.addLocatorHandler(page.locator(ANNOUNCEMENT), async () => { await closeAnnouncements(page); }).catch(() => {});
}

/** Who the page is signed in as (the analytics' own `piwik.userLogin`), or '' for a visitor. */
async function whoAmI(page) {
  return page.evaluate(() => (typeof window.piwik !== 'undefined' && window.piwik.userLogin && window.piwik.userLogin !== 'anonymous' ? window.piwik.userLogin : '')).catch(() => '');
}

/** Forget the browser's session: a visitor. */
async function dropSession(world) {
  await world.page.context().clearCookies({ domain: new URL(base(world)).hostname }).catch(async () => {
    // An older Playwright has no filter: take the site's cookies out one by one.
    const keep = (await world.page.context().cookies()).filter((c) => !new URL(base(world)).hostname.endsWith(c.domain.replace(/^\./, '')));
    await world.page.context().clearCookies();
    if (keep.length) await world.page.context().addCookies(keep);
  });
  world.maSignedIn = '';
}

/** Fill in the sign-in form with a user name and a password, and send it. It asserts nothing. */
async function submitSignIn(world, username, password) {
  const page = world.page;
  await go(page, `${base(world)}/index.php?module=Login`);
  const login = page.locator('#login_form_login');
  await login.waitFor({ state: 'visible', timeout: WAIT.element }).catch(() => {
    throw failure(page, 'The sign-in page shows no sign-in form.', { hint: 'Sign out first ("Given I am not logged in"); a signed-in browser is sent past the form.' });
  });
  await login.fill(username);
  await page.locator('#login_form_password').fill(password);
  await Promise.all([
    page.waitForLoadState('domcontentloaded', { timeout: WAIT.page }).catch(() => {}),
    page.locator('#login_form_submit').click(),
  ]);
  // The form sends the browser on to the dashboard. A dashboard that keeps loading on a busy machine does not make the
  // sign-in fail: the step that checks it reads the user the page names.
  await settle(page).catch(() => {});
}

/** The message the sign-in form shows after a refusal, or ''. */
async function signInMessage(page) {
  const m = page.locator('#login_form .message_container, #login_form .alert, .loginSection .message_error, .message_container').filter({ hasText: /\S/ }).first();
  return (await m.isVisible().catch(() => false)) ? text(m) : '';
}

/**
 * Sign in with an account of the users registry: the first time in a run through the form, after that by putting its
 * session back. Either way the page must then say it is that account's.
 */
async function signInAs(world, handle) {
  const page = world.page;
  const user = resolveUser(world, handle);
  if (world.maSignedIn === handle && (await whoAmI(page)) === user.username) return;
  await dropSession(world);
  const kept = sessions.get(handle);
  if (kept) {
    // The session put back, checked on the reports' page by the user it names (a page that keeps loading on a busy
    // machine does not make the check fail).
    await page.context().addCookies(kept);
    await go(page, `${base(world)}/index.php?module=CoreHome&action=index&idSite=1&period=day&date=yesterday`).catch(() => {});
    if ((await until(() => whoAmI(page), WAIT.element)) === user.username) { world.maSignedIn = handle; return; }
    sessions.delete(handle);
    await dropSession(world);
  }
  await submitSignIn(world, user.username, user.password);
  const who = await until(() => whoAmI(page), WAIT.request);
  if (who !== user.username) {
    const said = await signInMessage(page);
    throw failure(page, `The "${handle}" user could not sign in${said ? `: ${said}` : '.'}`, { hint: `Check its user name and password in worldParameters.users; the build of the site makes the account "${user.username}".` });
  }
  await closeAnnouncements(page);
  const host = new URL(base(world)).hostname;
  sessions.set(handle, (await page.context().cookies()).filter((c) => host.endsWith(c.domain.replace(/^\./, ''))));
  world.maSignedIn = handle;
}

/**
 * A call of the analytics' HTTP API made from a signed-in page, as the page's own scripts make one (its token and
 * force_api_session); the answer's error message becomes a failure.
 */
async function api(page, method, params = {}) {
  const answer = await page.evaluate(async ({ method, params }) => {
    const body = new URLSearchParams({ module: 'API', method, format: 'json', token_auth: window.piwik.token_auth, force_api_session: '1', ...params });
    const r = await fetch('index.php', { method: 'POST', body, credentials: 'same-origin' });
    return r.json();
  }, { method, params });
  if (answer && answer.result === 'error') throw new Error(`${method}: ${answer.message}`);
  return answer;
}

/**
 * Work as the manager (worldParameters.manager) in a browser context of its own, for the removal of what a scenario
 * made: the scenario's own browser and session are left as they are.
 */
async function asManager(world, fn) {
  const user = resolveUser(world, settings(world).manager);
  const context = await world.page.context().browser().newContext({ ignoreHTTPSErrors: true });
  try {
    const page = await context.newPage();
    await page.goto(`${base(world)}/index.php?module=Login`, { waitUntil: 'domcontentloaded' });
    await page.locator('#login_form_login').fill(user.username);
    await page.locator('#login_form_password').fill(user.password);
    await Promise.all([page.waitForLoadState('domcontentloaded'), page.locator('#login_form_submit').click()]);
    await until(async () => (await whoAmI(page)) === user.username, WAIT.request);
    return await fn(page, user);
  } finally {
    await context.close().catch(() => {});
  }
}

Before(function () {
  current = this;
  this.maSecrets = [];
  this.maSignedIn = '';
  // What the scenario made or changed, put back after it: goal and website names, and the IP mask it found.
  this.maMade = { goals: new Set(), websites: new Set(), ipMask: null };
  this.maRequests = [];
  if (this.page) {
    this.page.on('request', (r) => this.maRequests.push(r.url()));
    watchAnnouncements(this.page);
  }
});

After(async function () {
  const made = this.maMade;
  if (!made || (!made.goals.size && !made.websites.size && made.ipMask === null) || !this.page) return;
  await asManager(this, async (page, user) => {
    await page.goto(`${base(this)}/index.php?module=CoreHome&action=index&idSite=1&period=day&date=yesterday`, { waitUntil: 'domcontentloaded' });
    if (made.goals.size) {
      const sites = await api(page, 'SitesManager.getSitesIdWithAdminAccess');
      for (const idSite of sites) {
        for (const goal of (await api(page, 'Goals.getGoals', { idSite: String(idSite) })) || []) {
          if (made.goals.has(goal.name)) await api(page, 'Goals.deleteGoal', { idSite: String(idSite), idGoal: String(goal.idgoal) });
        }
      }
    }
    if (made.websites.size) {
      for (const site of (await api(page, 'SitesManager.getSitesWithAdminAccess')) || []) {
        if (made.websites.has(site.name)) await api(page, 'SitesManager.deleteSite', { idSite: String(site.idsite), passwordConfirmation: user.password });
      }
    }
    if (made.ipMask !== null) {
      await api(page, 'PrivacyManager.setAnonymizeIpSettings', { anonymizeIPEnable: '1', ipAddressMaskLength: String(made.ipMask), useAnonymizedIpForVisitEnrichment: '0', passwordConfirmation: user.password });
    }
  });
});

// The steps this pack shares with the packs of other web analytics systems run this pack's implementation when the
// site is this system: its tracker script answers at /matomo.js (web-analytics-shared.js).
require('./web-analytics-shared').sharedSystem('matomo', async (world, address) => {
  const response = await world.context.request.get(`${address}/matomo.js`, { failOnStatusCode: false, timeout: 10000 });
  return response.status() === 200 && /matomo|piwik/i.test((await response.text()).slice(0, 4000));
});

module.exports = {
  WAIT, failure, friendly, hide, base, settings, resolveUser, escape, until, text, settle, go, closeAnnouncements,
  watchAnnouncements, whoAmI, dropSession, submitSignIn, signInMessage, signInAs, api, asManager,
};
