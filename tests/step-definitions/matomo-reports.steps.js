'use strict';

// The reports: the dashboard and its widgets, a report opened from the menu as a person opens it, the figures of a
// report (Visits, Pageviews …), the rows of its tables, the visits log, the date range and the segments. Every step
// waits on the analytics' own signals (its request queue empty, no loading sign), never on the clock.

const { When, Then } = require('@cucumber/cucumber');
const h = require('./matomo-helpers');

/** The reports' address for the default site and day: the page a person lands on after signing in. */
function home(world) {
  return `${h.base(world)}/index.php?module=CoreHome&action=index&idSite=1&period=day&date=yesterday`;
}

/** Make sure the page is one of the analytics' reporting pages: the period selector is theirs (its admin pages have a menu too). */
async function onReports(world) {
  const page = world.page;
  if (!(await page.locator('#periodString').isVisible().catch(() => false))) await h.go(page, home(world));
}

/** The figure of a report by its title ("Visits", "Pageviews" …): its value as shown, or null. */
async function figure(page, title) {
  return page.evaluate((title) => {
    const cards = [...document.querySelectorAll('.metricValue')].filter((c) => c.offsetParent !== null);
    for (const c of cards) {
      const t = c.querySelector('.metricValue__title');
      if (t && t.textContent.trim().toLowerCase() === title.toLowerCase()) return (c.querySelector('.metricValue__number') || {}).textContent.trim();
    }
    return null;
  }, title);
}

/** The visible figures' titles, for a failure's message. */
async function figureTitles(page) {
  return page.evaluate(() => [...document.querySelectorAll('.metricValue__title')].filter((t) => t.offsetParent !== null).map((t) => t.textContent.trim()));
}

/** The rows of the visible report tables: [{ label, cells: { 'Visits': '5', … } }]. */
async function reportRows(page) {
  return page.evaluate(() => {
    const rows = [];
    for (const table of [...document.querySelectorAll('table.dataTable')].filter((t) => t.offsetParent !== null)) {
      const heads = [...table.querySelectorAll('thead th')].map((th) => ((th.querySelector('.thDIV') || th).textContent || '').replace(/\s+/g, ' ').trim());
      for (const tr of table.querySelectorAll('tbody tr')) {
        const tds = [...tr.querySelectorAll('td')];
        if (!tds.length) continue;
        const label = (tds[0].querySelector('.label .value, .value') || tds[0]).textContent.replace(/\s+/g, ' ').trim();
        const cells = {};
        // A cell shows its value (.value); it also holds hidden figures (its share of the total) for its tooltip.
        tds.forEach((td, i) => { if (heads[i]) cells[heads[i]] = ((td.querySelector('.value') || td).textContent || '').replace(/\s+/g, ' ').trim(); });
        rows.push({ label, cells });
      }
    }
    return rows;
  });
}

/**
 * Open the dashboard of the site the reports are about.
 *
 * Example #1: When I open the dashboard
 * Example #2: And I open the dashboard
 * Example #3: When we open the dashboard
 * Example #4: Given I open the dashboard
 * Example #5: * we open the dashboard
 *
 */
When(/^(?:I|we) open the dashboard$/, async function () {
  await h.go(this.page, `${home(this)}#?idSite=1&period=day&date=yesterday&category=Dashboard_Dashboard&subcategory=1`);
});

/**
 * The dashboard shows this widget (its name in the widget's title bar).
 *
 * Example #1: Then the dashboard should show the widget "Visits Overview"
 * Example #2: And the dashboard should show the widget "Visits Over Time"
 * Example #3: Then the dashboard should show the widget "Channel Types"
 * Example #4: And the dashboard should show the widget "Visits in real-time"
 * Example #5: * the dashboard should show the widget "Visitor Map"
 *
 * Fails with: The dashboard shows no widget "Sales Funnel"; it shows: Visits in real-time, Visits Over Time, …
 * Hint: Check the widget's name as its title bar shows it.
 */
Then(/^the dashboard should show the widget "([^"]+)"$/, async function (name) {
  const page = this.page;
  const names = async () => page.evaluate(() => [...document.querySelectorAll('.widget .widgetName')].filter((w) => w.offsetParent !== null).map((w) => w.textContent.replace(/\s+/g, ' ').trim()));
  const ok = await h.until(async () => (await names()).some((n) => n === name));
  if (!ok) throw h.failure(page, `The dashboard shows no widget "${name}"; it shows: ${(await names()).join(', ') || 'none'}`, { hint: 'Check the widget\'s name as its title bar shows it.' });
});

/**
 * Open a report from the menu as a person does: the category ("Visitors", "Behaviour", "Acquisition", "Goals") then
 * the report in it; the step waits until the report's page has loaded.
 *
 * Example #1: When I open the "Visits Log" report under "Visitors"
 * Example #2: When I open the "Pages" report under "Behaviour"
 * Example #3: And I open the "All Channels" report under "Acquisition"
 * Example #4: When we open the "Overview" report under "Goals"
 * Example #5: * I open the "Campaigns" report under "Acquisition"
 *
 * Fails with: The menu has no report "Funnels" under "Behaviour"; it has: Pages, Entry pages, …
 * Hint: Check the names as the menu shows them; an account sees the reports of the sites it may view.
 */
When(/^(?:I|we) open the "([^"]+)" report under "([^"]+)"$/, async function (report, category) {
  const page = this.page;
  await onReports(this);
  // The menu's names as a person sees them (each also carries a word for screen readers, "Menu", that is hidden).
  const seen = (sel, root) => page.evaluate(({ sel, root }) => [...(root === null ? document : document.querySelectorAll('#secondNavBar li.menuTab')[root]).querySelectorAll(sel)]
    .map((e) => (e.innerText || '').replace(/\s+/g, ' ').trim()), { sel, root });
  const cats = await seen('#secondNavBar li.menuTab > a.item, #secondNavBar li.menuTab > .item', null);
  const c = cats.findIndex((t) => t === category);
  if (c < 0) throw h.failure(page, `The menu has no category "${category}"; it has: ${cats.filter(Boolean).join(', ')}`, { hint: 'Check the name as the menu shows it.' });
  const tab = page.locator('#secondNavBar li.menuTab').nth(c);
  const subs = async () => (await tab.locator('ul li a.item').evaluateAll((as) => as.map((a) => (a.innerText || a.textContent).replace(/\s+/g, ' ').trim())));
  // A category shows its reports once it is opened: open it when the report is not shown yet.
  let names = await subs();
  let r = names.findIndex((t) => t === report);
  if (r < 0 || !(await tab.locator('ul li a.item').nth(r).isVisible())) {
    await tab.locator('> a.item, > .item').first().click();
    await h.until(async () => { names = await subs(); r = names.findIndex((t) => t === report); return r >= 0 && tab.locator('ul li a.item').nth(r).isVisible(); }, h.WAIT.element);
  }
  if (r < 0) throw h.failure(page, `The menu has no report "${report}" under "${category}"; it has: ${names.filter(Boolean).join(', ')}`, { hint: 'Check the names as the menu shows them; an account sees the reports of the sites it may view.' });
  const item = tab.locator('ul li a.item').nth(r);
  await item.click();
  await h.until(async () => (await page.title()).includes(`${category} > ${report}`), h.WAIT.request);
  await h.settle(page);
});

/**
 * A figure of the report shown reads this value ("Visits", "Pageviews", "Searches", "Bounce Rate" …), as the page
 * shows it ("5", "40%", "1 min 37s").
 *
 * Example #1: Then the figure "Visits" should read "5"
 * Example #2: And the figure "Pageviews" should read "8"
 * Example #3: Then the figure "Searches" should read "1"
 * Example #4: And the figure "Bounce Rate" should read "40%"
 * Example #5: * the figure "Actions per Visit" should read "1.8"
 *
 * Fails with: The figure "Visits" reads "3", not "5".
 * Hint: Check the date range and the segment the report is for; reports of today need the archiving to have run.
 */
Then(/^the figure "([^"]+)" should read "([^"]*)"$/, async function (title, expected) {
  const page = this.page;
  const ok = await h.until(async () => (await figure(page, title)) === expected, h.WAIT.request);
  if (!ok) {
    const got = await figure(page, title);
    if (got === null) throw h.failure(page, `The page shows no figure "${title}"; it shows: ${(await figureTitles(page)).join(', ') || 'none'}`, { hint: 'Open a report with figures first (the dashboard, or an Overview).' });
    throw h.failure(page, `The figure "${title}" reads "${got}", not "${expected}".`, { hint: 'Check the date range and the segment the report is for; reports of today need the archiving to have run.' });
  }
});

/**
 * A table of the report shown lists a row with this label, and with a count in a column when the step names one
 * (the column as its heading says it: "Visits", "Pageviews", "Conversions" …).
 *
 * Example #1: Then the report should list "blog.example.org"
 * Example #2: Then the report should list "Campaigns" with 1 in "Visits"
 * Example #3: And the report should list "webship-newsletter" with 1 in "Unique visitors"
 * Example #4: Then the report should list "analytics"
 * Example #5: * the report should list "Direct Entry" with 2 in "Visits"
 *
 * Fails with: The report lists no row "Social Networks"; it lists: Direct Entry, Websites, Campaigns
 * Hint: Check the label as the table shows it, and the date range of the report.
 */
Then(/^the report should list "([^"]+)"(?: with (\d+) in "([^"]+)")?$/, async function (label, count, column) {
  const page = this.page;
  const find = async () => (await reportRows(page)).find((r) => r.label === label || r.label.replace(/^\//, '') === label.replace(/^\//, ''));
  const ok = await h.until(async () => {
    const row = await find();
    // A (\d+) of the step comes as a number (the integer parameter type).
    return row && (count == null || row.cells[column] === String(count));
  }, h.WAIT.request);
  if (ok) return;
  const row = await find();
  if (!row) {
    const labels = (await reportRows(page)).map((r) => r.label);
    throw h.failure(page, `The report lists no row "${label}"; it lists: ${labels.slice(0, 12).join(', ') || 'nothing'}`, { hint: 'Check the label as the table shows it, and the date range of the report.' });
  }
  if (!(column in row.cells)) throw h.failure(page, `The report has no column "${column}"; it has: ${Object.keys(row.cells).join(', ')}`, { hint: 'Check the column\'s heading.' });
  throw h.failure(page, `The row "${label}" has ${row.cells[column]} in "${column}", not ${count}.`, { hint: 'Check the date range and the segment the report is for.' });
});

/**
 * The visits log shown lists this many visits (one card per visit).
 *
 * Example #1: Then the visits log should list 5 visits
 * Example #2: And the visits log should list 1 visit
 * Example #3: Then the visits log should list 5 visits
 * Example #4: And the visits log should list 35 visits
 * Example #5: * the visits log should list 1 visit
 *
 * Fails with: The visits log lists 4 visits, not 5.
 * Hint: Check the date range and the segment; the log shows 10, 25 … visits a page.
 */
Then(/^the visits log should list (\d+) visits?$/, async function (count) {
  const page = this.page;
  const n = () => page.locator('.dataTableVizVisitorLog .card.row').filter({ visible: true }).count();
  const ok = await h.until(async () => (await n()) === Number(count), h.WAIT.request);
  if (!ok) throw h.failure(page, `The visits log lists ${await n()} visits, not ${count}.`, { hint: 'Check the date range and the segment; the log shows 10, 25 … visits a page.' });
});

/**
 * The visits log shows a visit that has all these texts (its referrer, a campaign, a page, a goal, a country …).
 *
 * Example #1: Then the visits log should show a visit with "Campaign: webship-newsletter" and "Contact page"
 * Example #2: Then the visits log should show a visit with "blog.example.org"
 * Example #3: And the visits log should show a visit with "Germany" and "search.example.com"
 * Example #4: Then the visits log should show a visit with "/webship-test/index.html"
 * Example #5: * the visits log should show a visit with "analytics" and "Contact page"
 *
 * Fails with: The visits log shows no visit with "Campaign: spring-sale".
 * Hint: Check the texts as a visit's card shows them, and the date range of the log.
 */
Then(/^the visits log should show a visit with ((?:"[^"]+"(?:, | and )?)+)$/, async function (list) {
  const page = this.page;
  const wanted = [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  let card = page.locator('.dataTableVizVisitorLog .card.row');
  for (const w of wanted) card = card.filter({ hasText: w });
  const ok = await h.until(async () => (await card.count()) > 0, h.WAIT.request);
  if (!ok) throw h.failure(page, `The visits log shows no visit with ${wanted.map((w) => `"${w}"`).join(' and ')}.`, { hint: 'Check the texts as a visit\'s card shows them, and the date range of the log.' });
});

/**
 * Choose the date range of the reports from the period selector's choices ("Today", "Yesterday", "Last 7 days", "Last
 * 30 days", "Last week (Mon - Sun)", "Last month" …), and apply it.
 *
 * Example #1: When I choose the date range "Last 7 days"
 * Example #2: When I choose the date range "Yesterday"
 * Example #3: And I choose the date range "Today"
 * Example #4: When we choose the date range "Last 30 days"
 * Example #5: * I choose the date range "Last month"
 *
 * Fails with: The period selector offers no "Last 3 days"; it offers: Today, Yesterday, Last 7 days, …
 * Hint: Check the choice as the period selector shows it.
 */
When(/^(?:I|we) choose the date range "([^"]+)"$/, async function (choice) {
  const page = this.page;
  await onReports(this);
  const selector = page.locator('#periodString');
  if (!(await selector.locator('#periodMore').isVisible().catch(() => false))) await selector.locator('.title').first().click();
  const label = selector.locator('label').filter({ hasText: new RegExp(`^\\s*${h.escape(choice)}\\s*$`) }).first();
  if (!(await label.isVisible({ timeout: h.WAIT.element }).catch(() => false))) {
    await label.waitFor({ state: 'visible', timeout: h.WAIT.element }).catch(() => {});
  }
  if (!(await label.isVisible().catch(() => false))) {
    const offered = await selector.evaluate((s) => [...s.querySelectorAll('input[id^="preset_date_"] + label, label[for^="preset_date_"]')].map((l) => l.textContent.trim()).filter(Boolean));
    throw h.failure(page, `The period selector offers no "${choice}"; it offers: ${offered.join(', ')}`, { hint: 'Check the choice as the period selector shows it.' });
  }
  await label.click();
  const before = page.url();
  await selector.locator('input[type=submit][value="Apply"], #calendarApply, button:has-text("Apply")').filter({ visible: true }).first().click();
  await h.until(() => page.url() !== before, h.WAIT.request);
  await h.settle(page);
});

/**
 * Show the reports for a segment the site has (the segment list of the segment bar), by its name; "All visits" goes
 * back to every visit.
 *
 * Example #1: When I choose the segment "Visits from a campaign"
 * Example #2: When I choose the segment "All visits"
 * Example #3: And I choose the segment "Visits from a campaign"
 * Example #4: When we choose the segment "All visits"
 * Example #5: * I choose the segment "Visits from a campaign"
 *
 * Fails with: The segment list has no segment "Returning visitors"; it has: All visits, Visits from a campaign
 * Hint: The build of the site makes the segment "Visits from a campaign"; an account sees the segments shared with it.
 */
When(/^(?:I|we) choose the segment "([^"]+)"$/, async function (name) {
  const page = this.page;
  await onReports(this);
  const bar = page.locator('.segmentEditorPanel').first();
  await bar.locator('.segmentationTitle, .title').first().click();
  const list = bar.locator('.segmentList');
  await list.waitFor({ state: 'visible', timeout: h.WAIT.element }).catch(() => {});
  // The default segment's entry also says "(default)".
  const item = list.locator('li').filter({ hasText: new RegExp(`^\\s*${h.escape(name)}(\\s*\\(default\\))?\\s*$`) }).first();
  const entry = (await item.count()) ? item : list.locator('li').filter({ has: page.locator('.segname', { hasText: new RegExp(`^\\s*${h.escape(name)}\\s*$`) }) }).first();
  if (!(await entry.count())) {
    const names = await list.evaluate((l) => [...l.querySelectorAll('li .segname, li')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean)).catch(() => []);
    throw h.failure(page, `The segment list has no segment "${name}"; it has: ${[...new Set(names)].join(', ') || 'nothing'}`, { hint: 'The build of the site makes the segment "Visits from a campaign"; an account sees the segments shared with it.' });
  }
  const before = page.url();
  await entry.locator('.segname').first().click().catch(() => entry.click());
  await h.until(() => page.url() !== before, h.WAIT.request);
  await h.settle(page);
});

/**
 * The segment bar shows this segment as the one the reports are for.
 *
 * Example #1: Then the reports should be for the segment "Visits from a campaign"
 * Example #2: Then the reports should be for the segment "All visits"
 * Example #3: And the reports should be for the segment "Visits from a campaign"
 * Example #4: Then the reports should be for the segment "All visits"
 * Example #5: * the reports should be for the segment "Visits from a campaign"
 *
 * Fails with: The reports are for the segment "All visits", not "Visits from a campaign".
 * Hint: Choose the segment first: "When I choose the segment …".
 */
Then(/^the reports should be for the segment "([^"]+)"$/, async function (name) {
  const page = this.page;
  const shown = () => h.text(page.locator('.segmentEditorPanel .segmentationTitle').first());
  const ok = await h.until(async () => (await shown()).includes(name), h.WAIT.request);
  if (!ok) throw h.failure(page, `The reports are for the segment "${await shown()}", not "${name}".`, { hint: 'Choose the segment first: "When I choose the segment …".' });
});
