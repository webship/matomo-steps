<p align="center"><img src="https://raw.githubusercontent.com/webship/matomo-steps/2.0.x/assets/logo.svg" alt="Matomo logo" width="160"></p>

# matomo-steps

[![Test](https://github.com/webship/matomo-steps/actions/workflows/test.yml/badge.svg)](https://github.com/webship/matomo-steps/actions/workflows/test.yml)

<!-- links:start -->
**Links:** [npm](https://www.npmjs.com/package/@webship-js/matomo-steps) · [GitHub](https://github.com/webship/matomo-steps) · [Issues](https://github.com/webship/matomo-steps/issues) · [Changelog](https://github.com/webship/matomo-steps/blob/2.0.x/CHANGELOG.md) · [Docs](https://webship.co/docs/webship-js/2.0.x/matomo-step-definitions) · [Webship-js](https://webship.co/docs/webship-js/2.0.x)
<!-- links:end -->

Cucumber step definitions for testing Matomo, the open-source web analytics, with
[webship-js](https://webship.co/docs/webship-js/2.0.x), a BDD browser automation harness built on Playwright and
Cucumber-js. The pack covers what a person does with the analytics of a website:

- **signing in and out**: an account of the users registry by its handle, the sign-in form, a wrong password refused,
  who the page is signed in as, signing out, and no request of the reports to any other site;
- **the dashboard and the reports**: the dashboard's widgets, a report opened from the menu as a person opens it
  (Visitors, Behaviour, Acquisition, Goals), its figures ("Visits", "Pageviews", "Bounce Rate" …) and the rows of its
  tables, with a count in a column;
- **the visits log**: how many visits it lists, and a visit with its referrer, campaign, pages and goal;
- **date ranges and segments**: a range of the period selector ("Yesterday", "Last 7 days" …) and a segment of the
  segment bar;
- **goals and websites**: adding one and deleting it again, the goals and websites listed, the tracking code a website
  is given;
- **privacy**: how many bytes of visitors' IP addresses are masked, changing it, and the opt-out a website offers its
  visitors;
- **the tracking code at work**: a visit to a test page that carries it, recorded or not (after an opt-out);
- **what an account may do**: an item offered to it or not (an account with view access adds no goal).

Every step waits on the analytics' own signals: its pages load their reports through one request queue
(`globalAjaxQueue`, empty when every request has come back) and show a loading sign meanwhile; the tracker has loaded
when its command queue `_paq` is no longer a plain list. The one wait that is a time is the analytics' own: its form
fields read what is typed 50 ms after the last key, so a step that types into one gives it that time before it sends
the form.

What a scenario adds (goals, websites) is removed at its end, each by its exact name, and a setting it changes (the IP
mask) is put back, by the manager account in a browser session of its own. The visits a run makes to the test pages
today are removed by the build script's `TIDY_ONLY=1` (or the Webship Workspace's `cmd-tools-matomo-cli.sh <site>
--tidy`), with the analytics' own GDPR tools.

No step phrase names the platform: a scenario reads `When I open the "Visits Log" report under "Visitors"` and
`Then visitors' IP addresses should be masked by 2 bytes`.

CI builds a real site with [DDEV](https://ddev.com) on the runner (the release 6.0.0, its zip checked against the
release's digest, installed by the analytics' own web installer on Apache, PHP 8.4 and MariaDB 11.4, with the accounts
of the suite, a goal, a segment, test pages that carry the tracking code and seven days of visits, archived), runs the
whole suite against it twice on every push and pull request, removes what each run left and checks the site then holds
what it held before, then runs the assertions that must fail; see [The test site](#the-test-site) and
[`.github/workflows/test.yml`](.github/workflows/test.yml).

## Signing in first

Most scenarios start by signing in, so these are the steps to know first:

| Step | What it does |
| --- | --- |
| `Given I am a logged in user with the "editor" user` | Signs in as an account of the users registry, by its handle. The first time in a run through the form, then its session is put back |
| `When I log in with the "editor" user` | Fills and sends the sign-in form with the account's user name and password, and asserts nothing: for scenarios about the sign-in itself |
| `When I log in as "editor" with the password "wrong"` | The sign-in form, with a user name and a password as typed |
| `Given I am not logged in` | The browser forgets its session: a visitor |
| `Then I should be logged in with the "editor" user` | The page is signed in as that account |
| `When I sign out of the web analytics` | The sign-out of the top bar; waits until the sign-in form shows |
| `Then I should be signed out of the web analytics` | The reports send the browser to the sign-in form |
| `Then the web analytics should refuse "viewer" with a wrong password` | A wrong password (made by the step) is refused, and nobody is signed in |
| `Then the web analytics should make no outside requests` | No request of the scenario went to another site |

```gherkin
Scenario: Signing out
  Given I am a logged in user with the "editor" user
  When I sign out of the web analytics
  Then I should be signed out of the web analytics
```

## From nothing to a green run

What the machine needs: Docker, [DDEV](https://ddev.com), git, curl, python3, and Node.js 24 or later with npm. The
analytics and its database run in DDEV's containers.

**1. The site.** Either way makes the same site: the release 6.0.0, the accounts `administrator`, `editor` and
`viewer` (password `dD.123123ddd`), the goal "Contact page", the segment "Visits from a campaign", the test pages at
`/webship-test/` and five visits on each of the seven days before today (see [The test site](#the-test-site)).

The pack's own build script (the one CI runs) makes it in a DDEV project:

```bash
git clone https://github.com/webship/matomo-steps.git
SITE_DIR="$PWD/matomo-site" matomo-steps/.github/scripts/build-ddev-site.sh
```

The site answers at `https://matomosteps.ddev.site`.

In the [Webship Workspace](https://github.com/webship/workspace) (container-based, DDEV by default), its Matomo plugin
builds the same site in a sites folder, on DDEV, Docker Compose or Podman, and wires this pack into the testing setup of
the site. Its accounts are the same three, with the workspace's shared password:

```bash
bash core/scripts/plugins.sh --require @webship.co/workspace-matomo --with-needs
bash core/scripts/plugins.sh --activate matomo --with-needs
bash core/scripts/plugins.sh --install matomo
bash dev/cmd-matomo-project.sh analytics --install --add-users --sample-data
bash dev/cmd-tools-testing.sh analytics --run
```

That site answers at `https://analytics.ddev.site`.

**2. A test project.**

```bash
mkdir analytics-tests && cd analytics-tests
npm init -y
npm install --save-dev webship-js @webship-js/matomo-steps
npx init-webship-js
```

**3. `cucumber.js`.** Add the pack's step definitions after webship-js's own, and give the world its parameters:

```javascript
requireModule: ['tsx/cjs'],
require: [
  'node_modules/webship-js/tests/step-definitions/**/*.js',
  'node_modules/@webship-js/matomo-steps/tests/step-definitions/**/*.js',
],
tags: process.env.CUCUMBER_TAGS || 'not @wip and not @must-fail',
worldParameters: {
  launchUrl: process.env.LAUNCH_URL || 'https://matomosteps.ddev.site',
  // The website the reports are about, and the address of the test pages that carry its tracking code.
  site: 'Webship test site',
  testPages: '/webship-test/',
  // The account that removes what a scenario made and puts back a setting it changed: one with superuser access.
  manager: 'administrator',
  users: {
    administrator: { username: 'administrator', password: process.env.ANALYTICS_ADMINISTRATOR_PASSWORD },
    editor: { username: 'editor', password: process.env.ANALYTICS_EDITOR_PASSWORD },
    viewer: { username: 'viewer', password: process.env.ANALYTICS_VIEWER_PASSWORD },
  },
  // … webship-js's own parameters (minWaitTime, screenshot, javascript …)
},
```

This repository's own [`cucumber.js`](cucumber.js) is a whole example.

**4. A feature.** Copy one of the pack's features (they ship in `node_modules/@webship-js/matomo-steps/tests/features/`)
into `tests/features/`, or write one:

```gherkin
Feature: The reports
  Scenario: Yesterday's visits
    Given I am a logged in user with the "viewer" user
    When I open the dashboard
    Then the figure "Visits" should read "5"
```

**5. Run.** Set `LAUNCH_URL` to the site's address (the default is the build script's), and run:

```bash
LAUNCH_URL=https://matomosteps.ddev.site npx cucumber-js
LAUNCH_URL=https://analytics.ddev.site npx cucumber-js        # the Workspace's site
npx cucumber-js tests/features/goals.feature                  # one feature
CUCUMBER_TAGS=@privacy npx cucumber-js                        # one tag
```

## Install

```bash
npm install --save-dev webship-js @webship-js/matomo-steps
```

Then add its steps to `cucumber.js`, after those of webship-js, as in [From nothing to a green run](#from-nothing-to-a-green-run).

In the [Webship Workspace](https://webship.co/docs/webship-workspace/1.0.x) (container-based, DDEV by default), the [`@webship.co/workspace-matomo`](https://webship.co/docs/webship-workspace/1.0.x/plugins/matomo) plugin builds a site and wires this pack into its tests: see [its Install section](https://github.com/webship/workspace-matomo#install).

## Steps

Each step's JSDoc in [`tests/step-definitions/`](tests/step-definitions) gives five ways to write it and what it says
when it fails.

### The dashboard and the reports

| Step | What it does |
| --- | --- |
| `When I open the dashboard` | The dashboard of the site, for yesterday |
| `Then the dashboard should show the widget "Visits Overview"` | A widget by the name in its title bar |
| `When I open the "Visits Log" report under "Visitors"` | A report from the menu: the category, then the report in it |
| `Then the figure "Visits" should read "5"` | A figure of the report shown, as the page shows it (`"40%"`, `"1 min 37s"`) |
| `Then the report should list "blog.example.org"` | A row of the report's tables, by its label |
| `Then the report should list "Campaigns" with 1 in "Visits"` | … with a count in a column, by the column's heading |
| `Then the visits log should list 5 visits` | How many visits the visits log shows |
| `Then the visits log should show a visit with "Campaign: webship-newsletter" and "Contact page"` | A visit that has all these texts |
| `When I choose the date range "Last 7 days"` | A choice of the period selector, applied |
| `When I choose the segment "Visits from a campaign"` | A segment of the segment bar ("All visits" for every visit) |
| `Then the reports should be for the segment "Visits from a campaign"` | The segment the reports are for |

### Goals, websites and privacy

| Step | What it does |
| --- | --- |
| `When I add the goal "Products page" for visits to pages whose URL contains "products.html"` | Goals > Manage Goals > Add a new goal; removed at the end of the scenario |
| `When I delete the goal "Products page"` | Its Delete, confirmed |
| `Then the goals should list "Contact page"` / `should not list` | The goals of Manage Goals |
| `When I add the website "Second test site" for the domain "second.example.org"` | Administration > Websites > Add a new measurable; removed at the end of the scenario |
| `When I delete the website "Second test site"` | Its Delete, confirmed with the account's password as the analytics asks |
| `Then the web analytics should list the website "Webship test site"` / `should not list` | The websites of Administration > Websites |
| `Then the tracking code of the website "Webship test site" should load the tracker` | Its tracking code sets this site's tracker address and that website's id |
| `Then visitors' IP addresses should be masked by 2 bytes` | Administration > Privacy > Anonymize data |
| `When I mask 3 bytes of visitors' IP addresses` | Changes it and saves; put back at the end of the scenario |
| `Then the web analytics should offer "Manage Goals"` / `should not offer "Add a new goal"` | A link or a button the signed-in account is offered, or not |

### The tracking code at work

| Step | What it does |
| --- | --- |
| `When I visit the test page "index.html"` | A test page that carries the tracking code, as a visitor's browser visits it; waits for the tracker and its request |
| `Then the visit should be recorded` / `should not be recorded` | The tracker sent the visit and the analytics accepted it, or nothing was sent |
| `When I opt out of being tracked on the test page "privacy.html"` | The opt-out the page offers, unticked; waits until it says "Opt-out complete" |
| `Then the test page "privacy.html" should say I am opted out` / `I am not opted out` | What the opt-out says |

## Rules of a suite

- **Accounts are configuration.** The build makes them; a scenario never creates or deletes one.
- **What a scenario adds, it removes**: goals and websites by their exact names, at its end, even when it fails; a
  changed IP mask is put back. Name your own goals and websites so that no real one shares the name.
- **The reports read yesterday** by default: the build's visits are on the days before today, so a day's figures read
  the same on every build. Run the suite on the day (UTC) the site was built; the next day, build it again.
- **A visitor has a browser of its own**: the test-page steps open the pages in a browser context of the scenario that
  was never signed in, and that presents itself as the desktop browser it is (its user agent and client hints).
- **Refuse sparingly**: the analytics blocks an address after many refused sign-ins (each run refuses one on
  purpose); `TIDY_ONLY=1` of the build script, or the Workspace tool's `--tidy`, unblocks it.

## What the analytics does that a suite meets

- A "what's new" popup opens over the reports after a sign-in: the pack closes it whenever it covers a step, with its
  own Close, so nothing is stored for the account.
- A notification about the server's PHP version may show on every page (seen with PHP 8.4.10); it covers nothing.
- The pages keep hidden templates of a loading sign and of an error notification: the steps read only what a person
  sees.
- Its forms read what is typed, not a value set into a field, and read it 50 ms after the last key (its fields debounce
  their key handler): the steps type, and give the field that time before they send the form.
- Deleting a website asks for the account's password again.
- It counts a browser that calls itself headless (in its user agent or its client hints) as a bot: it answers its
  visits and records none. The visitor's browser of the pack presents itself as the desktop browser it is.

## Phrases shared with other packs

Nine phrases are the same in the packs of other web analytics systems (`@webship-js/matomo-steps` and
`@webship-js/umami-steps`), so a feature reads the same whichever system it tests:

- `When I sign out of the web analytics`
- `Then I should be signed out of the web analytics`
- `Then the web analytics should refuse "…" with a wrong password`
- `Then the web analytics should make no outside requests`
- `Then the web analytics should (not) list the website "…"`
- `When I add the website "…" for the domain "…"`
- `When I delete the website "…"`
- `Then the tracking code of the website "…" should load the tracker`
- `Then the web analytics should (not) offer "…"`

Each pack carries the same `tests/step-definitions/web-analytics-shared.js`. A shared phrase is registered with
Cucumber once, by the pack that loads first, and each pack adds its own implementation, so a project can load both
packs with no ambiguous step. A shared step runs the implementation of the system the site is:

1. `worldParameters.webAnalyticsSystem` in `cucumber.js` (`"matomo"` or `"umami"`), when it is set;
2. else the only pack loaded;
3. else the pack whose probe recognises the site at `launchUrl` (Matomo: `/matomo.js` is its tracker; Umami:
   `/api/heartbeat` answers 200), asked once per address and run.

A project that tests both systems runs each against its own `launchUrl` (a profile each). When the probes cannot tell,
the step fails and asks for `webAnalyticsSystem`. In Cucumber's output a shared step's location is
`web-analytics-shared.js`.

## Users and roles

The accounts this suite signs in as, each with a real role of Matomo (the build makes them with its own tools).

| User | Role in Matomo | What they can do |
| --- | --- | --- |
| `administrator` | Super User | Everything, all websites |
| `editor` | Write access (website) | Reports, goals, annotations |
| `viewer` | View access (website) | Reports only |

Roles as Matomo documents them: https://matomo.org/faq/general/user-roles-in-matomo/

## Test users

| Handle | Access | Used for |
| --- | --- | --- |
| `administrator` | superuser | websites, privacy, the removal of what a scenario made |
| `editor` | write access to the test website | the reports, the visits log, goals |
| `viewer` | view access to the test website | the reports; what it may not do |

## The test site

[`.github/scripts/build-ddev-site.sh`](.github/scripts/build-ddev-site.sh) makes it in a DDEV project (`php`, Apache,
PHP 8.4, MariaDB 11.4):

1. the release zip, checked against the digest of the release;
2. the analytics' own web installer, its forms sent from inside the web container (newsletters and GeoIP left off), then
   set to work offline (`enable_internet_features = 0`: no marketplace, update check or feed);
3. the three accounts, the goal "Contact page" (a visit to `contact.html`), the segment "Visits from a campaign" (shared
   with every user);
4. the test pages at `/webship-test/` (`index.html`, `products.html`, `contact.html`, `search.html`, `privacy.html` with
   the opt-out), each with the tracking code;
5. five visits on each of the seven days before today, sent through the Tracking API: two direct, one from
   `blog.example.org`, one from `search.example.com`, one from the campaign `webship-newsletter`; two reach the contact
   page, one searches for "analytics". Yesterday reads 5 visits, 8 page views, 1 search; "Last 7 days" reads 30;
6. the reports archived (`console core:archive`).

The site script ([`site/matomo-site.php`](site/matomo-site.php)) works only through the analytics' own front doors:
its installer, its HTTP API and its Tracking API. `COUNTS_ONLY=1` prints what the site holds; `TIDY_ONLY=1` puts back
what a run may change.

## The assertions that must fail

[`tests/must-fail/assertions.feature`](tests/must-fail/assertions.feature) asserts what the site is not (a wrong figure,
a row or a visit it does not have, the wrong account …). `npm run test:must-fail` runs them and checks that each one
fails with a message, so a step that would pass anywhere is caught.

## Logo

The logo is the Matomo icon of [Simple Icons](https://simpleicons.org) 16.37.0 (CC0-1.0), filled with the brand colour
the set lists (`#3152A0`).

## Sponsor

Webship-js, its step packs, Webship Workspace and its plugins are free and open source. If they help your team, please [sponsor Webship](https://webship.co/sponsor). Sponsorship keeps them working with every new release of the platforms they test.

## License

MIT, see [LICENSE](LICENSE).
