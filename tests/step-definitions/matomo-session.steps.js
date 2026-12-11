'use strict';

// Session step definitions: signing in with the users registry, the sign-in form and its refusal, signing out, who the
// session is, and no request anywhere but the site.
//
// The other step files: matomo-reports.steps.js (the dashboard, the reports, the visits log, the dates and segments),
// matomo-manage.steps.js (goals, websites, privacy, what an account may do) and matomo-tracking.steps.js (the test
// pages that carry the tracking code, the opt-out).

const { Given, When, Then } = require('@cucumber/cucumber');
const shared = require('./web-analytics-shared').sharedKeywords('matomo', require('@cucumber/cucumber'));
const h = require('./matomo-helpers');

/**
 * Sign in with an account of the users registry in cucumber.js (`worldParameters.users`), by its handle, and make sure
 * the session is that account's. The first time in a run the account goes through the sign-in form; after that its
 * session is put back.
 *
 * Example #1: Given I am a logged in user with the "administrator" user
 * Example #2: Given I am a logged in user with the "editor" user
 * Example #3: Given we are a logged in user with the "viewer" user
 * Example #4: And I am a logged in user with the "editor" user
 * Example #5: When I am a logged in user with the "viewer" user
 *
 * Fails with: The "editor" user could not sign in: Wrong Username and password combination.
 * Hint: Check its user name and password in worldParameters.users; the build of the site makes the account "editor".
 */
Given(/^(I am|we are) a logged in user with the "([^"]*)" user$/, async function (pronounCase, handle) {
  await h.signInAs(this, handle);
});

/**
 * Sign in through the form with the user name and the password of an account of the users registry, and assert
 * nothing: the step to use when the scenario is about the sign-in itself.
 *
 * Example #1: When I log in with the "editor" user
 * Example #2: When I log in with the "viewer" user
 * Example #3: When we log in with the "administrator" user
 * Example #4: And I log in with the "editor" user
 * Example #5: When log in with the "viewer" user
 *
 */
When(/^(I |we )*log in with the "([^"]*)" user$/, async function (pronounCase, handle) {
  const user = h.resolveUser(this, handle);
  await h.dropSession(this);
  await h.submitSignIn(this, user.username, user.password);
});

/**
 * Fill in the sign-in form with a user name (or e-mail address) and a password as typed in the step, and send it. It
 * asserts nothing.
 *
 * Example #1: When I log in as "editor" with the password "not-the-right-password"
 * Example #2: When I log in as "nobody" with the password "whatever"
 * Example #3: When we log in as "viewer@example.com" with the password "wrong"
 * Example #4: And I log in as "viewer" with the password "x"
 * Example #5: When log in as "editor" with the password "wrong-password"
 *
 */
When(/^(I |we )*log in as "([^"]*)" with the password "([^"]*)"$/, async function (pronounCase, login, password) {
  await h.dropSession(this);
  await h.submitSignIn(this, login, password);
});

/**
 * Forget the browser's session: a visitor.
 *
 * Example #1: Given I am not logged in
 * Example #2: Given we are not logged in
 * Example #3: And I am not logged in
 * Example #4: When I am not logged in
 * Example #5: Given I am not logged in
 *
 */
Given(/^(I am|we are) not logged in$/, async function (pronounCase) {
  await h.dropSession(this);
});

/**
 * The page is signed in as this account of the users registry: the analytics names it as the user of the page.
 *
 * Example #1: Then I should be logged in with the "editor" user
 * Example #2: Then I should be logged in with the "administrator" user
 * Example #3: And we should be logged in with the "viewer" user
 * Example #4: Then we should be logged in with the "editor" user
 * Example #5: And I should be logged in with the "viewer" user
 *
 * Fails with: The page is signed in as nobody, not as the "editor" user (editor).
 * Hint: Sign in first, or read what the sign-in form says.
 */
Then(/^(I|we) should be logged in with the "([^"]*)" user$/, async function (pronoun, handle) {
  const page = this.page;
  const user = h.resolveUser(this, handle);
  const who = await h.until(() => h.whoAmI(page), h.WAIT.request);
  if (who !== user.username) {
    const said = await h.signInMessage(page);
    throw h.failure(page, `The page is signed in as ${who ? `"${who}"` : 'nobody'}, not as the "${handle}" user (${user.username})${said ? `; the sign-in form says: ${said}` : ''}.`, { hint: 'Sign in first, or read what the sign-in form says.' });
  }
});

// Shared with the other web analytics packs: registered once for all of them, and run for the system the
// site is (web-analytics-shared.js).
{
const { When } = shared;
/**
 * Sign out of the web analytics: the sign-out icon of its top bar; the step waits until the sign-in form shows.
 *
 * Example #1: When I sign out of the web analytics
 * Example #2: And I sign out of the web analytics
 * Example #3: When we sign out of the web analytics
 * Example #4: Then I sign out of the web analytics
 * Example #5: * we sign out of the web analytics
 *
 * Fails with: Nobody is signed in to the web analytics: there is no sign-out in its top bar.
 * Hint: Sign in first.
 */
When(/^(?:I|we) sign out of the web analytics$/, async function () {
  const page = this.page;
  const out = page.locator('#topRightBar a[href*="module=Login&action=logout"], a[href*="action=logout"]').first();
  if (!(await out.isVisible().catch(() => false))) {
    throw h.failure(page, 'Nobody is signed in to the web analytics: there is no sign-out in its top bar.', { hint: 'Sign in first.' });
  }
  await Promise.all([page.waitForLoadState('domcontentloaded', { timeout: h.WAIT.page }).catch(() => {}), out.click()]);
  await page.locator('#login_form_login').waitFor({ state: 'visible', timeout: h.WAIT.request }).catch(() => {});
  this.maSignedIn = '';
});
}

// Shared with the other web analytics packs: registered once for all of them, and run for the system the
// site is (web-analytics-shared.js).
{
const { Then } = shared;
/**
 * The browser is signed out: the analytics' reports send it to the sign-in form, and no page names a user.
 *
 * Example #1: Then I should be signed out of the web analytics
 * Example #2: And I should be signed out of the web analytics
 * Example #3: Then we should be signed out of the web analytics
 * Example #4: And we should be signed out of the web analytics
 * Example #5: * I should be signed out of the web analytics
 *
 * Fails with: The web analytics still has a signed-in browser ("editor").
 * Hint: Sign out first: "When I sign out of the web analytics".
 */
Then(/^(?:I|we) should be signed out of the web analytics$/, async function () {
  const page = this.page;
  await h.go(page, `${h.base(this)}/index.php?module=CoreHome&action=index&idSite=1&period=day&date=yesterday`);
  const who = await h.whoAmI(page);
  const form = await page.locator('#login_form_login').isVisible().catch(() => false);
  if (who || !form) throw h.failure(page, `The web analytics still has a signed-in browser${who ? ` ("${who}")` : ''}.`, { hint: 'Sign out first: "When I sign out of the web analytics".' });
});
}

// Shared with the other web analytics packs: registered once for all of them, and run for the system the
// site is (web-analytics-shared.js).
{
const { Then } = shared;
/**
 * The web analytics refuses to sign in a user with a wrong password: its sign-in form stays, says so, and the page
 * names no user. The wrong password is made by the step (never a real one). The account must be one of the users
 * registry or any user name; the analytics blocks an address after many refusals, so refuse sparingly.
 *
 * Example #1: Then the web analytics should refuse "editor" with a wrong password
 * Example #2: And the web analytics should refuse "viewer" with a wrong password
 * Example #3: Then the web analytics should refuse "nobody" with a wrong password
 * Example #4: And the web analytics should refuse "viewer@example.com" with a wrong password
 * Example #5: * the web analytics should refuse "editor" with a wrong password
 *
 * Fails with: The web analytics did not refuse "editor" with a wrong password, as it should.
 * Hint: The sign-in form says "Wrong Username and password combination." for a wrong one.
 */
Then(/^the web analytics should refuse "([^"]+)" with a wrong password$/, async function (login) {
  const page = this.page;
  const users = (this.parameters && this.parameters.users) || {};
  const username = users[login] ? users[login].username : login;
  await h.dropSession(this);
  await h.submitSignIn(this, username, `Wrong-${Date.now().toString(36)}-password`);
  const said = await h.until(() => h.signInMessage(page), h.WAIT.request);
  const who = await h.whoAmI(page);
  if (who || !/wrong|incorrect|invalid/i.test(said || '')) {
    throw h.failure(page, `The web analytics did not refuse "${login}" with a wrong password, as it should${who ? `: the page is signed in as "${who}"` : ''}.`, { hint: 'The sign-in form says "Wrong Username and password combination." for a wrong one.' });
  }
});
}

// Shared with the other web analytics packs: registered once for all of them, and run for the system the
// site is (web-analytics-shared.js).
{
const { Then } = shared;
/**
 * No request of the browser went anywhere but the site's own address during the scenario (no font, script, feed or
 * check of another site).
 *
 * Example #1: Then the web analytics should make no outside requests
 * Example #2: And the web analytics should make no outside requests
 * Example #3: Then the web analytics should make no outside requests
 * Example #4: And the web analytics should make no outside requests
 * Example #5: * the web analytics should make no outside requests
 *
 * Fails with: The browser sent requests outside the site: https://example.net/font.woff2
 * Hint: Look at what the page loads from there; the site can be set to work offline (enable_internet_features = 0).
 */
Then(/^the web analytics should make no outside requests$/, async function () {
  const origin = new URL(h.base(this)).origin;
  const outside = [...new Set((this.maRequests || []).filter((u) => /^https?:/.test(u) && new URL(u).origin !== origin))];
  if (outside.length) {
    throw h.failure(this.page, `The browser sent requests outside the site: ${outside.slice(0, 5).join(', ')}${outside.length > 5 ? ` and ${outside.length - 5} more` : ''}`, { hint: 'Look at what the page loads from there; the site can be set to work offline (enable_internet_features = 0).' });
  }
});
}
