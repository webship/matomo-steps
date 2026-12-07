'use strict';

// The test pages that carry the tracking code (worldParameters.testPages, "/webship-test/" on the site the build makes),
// visited as a visitor's browser visits them: whether the visit is recorded (the tracker's request and the analytics'
// answer), and the opt-out a page offers its visitors. The waits are the tracker's own: its script has loaded when its
// command queue `_paq` is no longer a plain list.
//
// The visitor has a browser of its own for the scenario (a context of the same browser, closed at its end): never
// signed in, and presenting itself as the desktop browser it is, in its user agent and its client hints. The analytics
// counts a browser that calls itself headless as a bot: it answers its visits and records none of them.

const { When, Then, After } = require('@cucumber/cucumber');
const h = require('./matomo-helpers');

/** The visitor's page of the scenario, made at its first visit. */
async function visitor(world) {
  if (world.maVisitor && !world.maVisitor.isClosed()) return world.maVisitor;
  const ua = (await world.page.evaluate(() => navigator.userAgent)).replace(/HeadlessChrome/g, 'Chrome');
  const viewport = world.page.viewportSize() || { width: 1280, height: 800 };
  const context = await world.page.context().browser().newContext({ ignoreHTTPSErrors: true, userAgent: ua, viewport });
  world.maVisitor = await context.newPage();
  // Chromium also tells a page what it is in its client hints (navigator.userAgentData, which the tracker sends): the
  // same, with the headless brand named as the browser it is.
  if (world.page.context().browser().browserType().name() === 'chromium') {
    // The brands as the browser gives them, the headless one named as the browser it is; a page without a secure
    // context (about:blank) has none, so they come from the user agent then.
    const full = (ua.match(/Chrome\/([\d.]+)/) || [])[1] || '';
    const major = full.split('.')[0];
    const brands = await world.page.evaluate(() => (navigator.userAgentData ? navigator.userAgentData.brands : [])).catch(() => []);
    const named = (list) => list.map((b) => ({ brand: /headless/i.test(b.brand) ? 'Chromium' : b.brand, version: b.version }));
    const base = brands.length ? named(brands) : [{ brand: 'Chromium', version: major }, { brand: 'Not_A Brand', version: '24' }];
    const cdp = await context.newCDPSession(world.maVisitor);
    await cdp.send('Emulation.setUserAgentOverride', {
      userAgent: ua,
      userAgentMetadata: {
        brands: base,
        fullVersionList: base.map((b) => ({ brand: b.brand, version: b.brand === 'Chromium' ? full : `${b.version}.0.0.0` })),
        fullVersion: full, platform: 'Linux', platformVersion: '', architecture: 'x86', bitness: '64', model: '', mobile: false,
      },
    });
  }
  world.maVisitor.on('request', (r) => (world.maRequests || []).push(r.url()));
  return world.maVisitor;
}

After(async function () {
  if (this.maVisitor) await this.maVisitor.context().close().catch(() => {});
  this.maVisitor = null;
});

/** The address of a test page by its file name ("index.html"). */
function testPage(world, name) {
  const path = h.settings(world).testPages.replace(/\/?$/, '/');
  return `${h.base(world)}${path.startsWith('/') ? '' : '/'}${path}${name.replace(/^\//, '')}`;
}

/** Wait until the tracker's script has loaded on the page (it replaces the `_paq` list with its own queue). */
async function trackerReady(page) {
  return h.until(() => page.evaluate(() => typeof window._paq !== 'undefined' && !Array.isArray(window._paq) && typeof window.Matomo !== 'undefined').catch(() => false), h.WAIT.request);
}

/**
 * Visit a test page that carries the tracking code in the visitor's browser of the scenario; the step waits until the
 * tracker has loaded and, when it sends the visit, until the analytics has answered it.
 *
 * Example #1: When I visit the test page "index.html"
 * Example #2: When I visit the test page "products.html"
 * Example #3: And I visit the test page "contact.html"
 * Example #4: When we visit the test page "privacy.html"
 * Example #5: * I visit the test page "search.html?q=analytics"
 *
 * Fails with: The test page "index.html" did not load the tracker.
 * Hint: Check worldParameters.testPages and that the page carries the tracking code of the site.
 */
When(/^(?:I|we) visit the test page "([^"]+)"$/, async function (name) {
  const page = await visitor(this);
  this.maTracking = [];
  const sent = (r) => /\/matomo\.php(\?|$)/.test(r.url());
  const onRequest = (r) => { if (sent(r)) this.maTracking.push({ url: r.url(), status: null }); };
  const onResponse = (r) => { if (sent(r.request())) { const t = this.maTracking.find((x) => x.url === r.url() && x.status === null); if (t) t.status = r.status(); } };
  page.on('request', onRequest);
  page.on('response', onResponse);
  try {
    const answer = await page.goto(testPage(this, name), { waitUntil: 'load', timeout: h.WAIT.page });
    if (!answer || answer.status() >= 400) throw h.failure(page, `The test page "${name}" answered ${answer ? answer.status() : 'nothing'}.`, { hint: 'Check worldParameters.testPages: the build of the site puts the test pages at /webship-test/.' });
    if (!(await trackerReady(page))) throw h.failure(page, `The test page "${name}" did not load the tracker.`, { hint: 'Check worldParameters.testPages and that the page carries the tracking code of the site.' });
    // A sent visit has its answer before the step ends.
    await h.until(() => this.maTracking.every((t) => t.status !== null), h.WAIT.request);
  } finally {
    page.off('request', onRequest);
    page.off('response', onResponse);
  }
});

/**
 * The visit to the test page was recorded: the tracker sent it and the analytics accepted it, or it was not sent at all.
 *
 * Example #1: Then the visit should be recorded
 * Example #2: Then the visit should not be recorded
 * Example #3: And the visit should be recorded
 * Example #4: And the visit should not be recorded
 * Example #5: * the visit should be recorded
 *
 * Fails with: The visit was not recorded: the tracker sent nothing.
 * Hint: Visit a test page first; an opted-out browser sends nothing.
 */
Then(/^the visit should (not )?be recorded$/, async function (not) {
  const page = this.maVisitor || this.page;
  if (!this.maTracking) throw h.friendly({ message: 'No test page was visited in this scenario.', hint: 'Visit one first: When I visit the test page "index.html".' });
  const accepted = this.maTracking.filter((t) => t.status >= 200 && t.status < 300);
  if (not && this.maTracking.length) throw h.failure(page, `The visit was recorded: the tracker sent ${this.maTracking.length} request(s) to the analytics.`, { hint: 'An opted-out browser sends nothing; check the opt-out first.' });
  if (!not && !accepted.length) {
    throw h.failure(page, this.maTracking.length ? `The visit was not recorded: the analytics answered ${this.maTracking.map((t) => t.status).join(', ')}.` : 'The visit was not recorded: the tracker sent nothing.', { hint: 'Visit a test page first; an opted-out browser sends nothing.' });
  }
});

/** The opt-out box of a page and its message. */
async function optOut(page) {
  const box = page.locator('#matomo-opt-out input[type=checkbox]');
  await box.waitFor({ state: 'visible', timeout: h.WAIT.request }).catch(() => {});
  return box;
}

/**
 * Opt out of being tracked with the opt-out a test page offers (its box, unticked as a visitor unticks it); the step
 * waits until the page says the opt-out is complete.
 *
 * Example #1: When I opt out of being tracked on the test page "privacy.html"
 * Example #2: And I opt out of being tracked on the test page "privacy.html"
 * Example #3: When we opt out of being tracked on the test page "privacy.html"
 * Example #4: Given I opt out of being tracked on the test page "privacy.html"
 * Example #5: * I opt out of being tracked on the test page "privacy.html"
 *
 * Fails with: The test page "index.html" offers no opt-out.
 * Hint: The build puts the opt-out on "privacy.html".
 */
When(/^(?:I|we) opt out of being tracked on the test page "([^"]+)"$/, async function (name) {
  const page = await visitor(this);
  await page.goto(testPage(this, name), { waitUntil: 'load', timeout: h.WAIT.page });
  const box = await optOut(page);
  if (!(await box.isVisible().catch(() => false))) throw h.failure(page, `The test page "${name}" offers no opt-out.`, { hint: 'The build puts the opt-out on "privacy.html".' });
  if (await box.isChecked()) await box.click();
  const done = await h.until(async () => /opt-out complete/i.test(await h.text(page.locator('#matomo-opt-out'))), h.WAIT.request);
  if (!done) throw h.failure(page, 'The opt-out did not complete: the page does not say "Opt-out complete".', { hint: 'The opt-out keeps a cookie: a browser that refuses cookies cannot opt out.' });
});

/**
 * The opt-out of a test page says the browser is opted out, or that it is not.
 *
 * Example #1: Then the test page "privacy.html" should say I am opted out
 * Example #2: Then the test page "privacy.html" should say I am not opted out
 * Example #3: And the test page "privacy.html" should say I am opted out
 * Example #4: Then the test page "privacy.html" should say we are not opted out
 * Example #5: * the test page "privacy.html" should say we are opted out
 *
 * Fails with: The test page "privacy.html" says: You are not opted out. Uncheck this box to opt-out.
 * Hint: Opt out first: When I opt out of being tracked on the test page "privacy.html".
 */
Then(/^the test page "([^"]+)" should say (?:I am|we are) (not )?opted out$/, async function (name, not) {
  const page = await visitor(this);
  await page.goto(testPage(this, name), { waitUntil: 'load', timeout: h.WAIT.page });
  await optOut(page);
  const want = not ? /you are not opted out/i : /you are currently opted out/i;
  const ok = await h.until(async () => want.test(await h.text(page.locator('#matomo-opt-out'))), h.WAIT.request);
  if (!ok) throw h.failure(page, `The test page "${name}" says: ${await h.text(page.locator('#matomo-opt-out label'))}`, { hint: 'Opt out first: When I opt out of being tracked on the test page "privacy.html".' });
});
