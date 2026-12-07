@must-fail
Feature: Assertions that must fail
  Each scenario asserts what the test site is not: its last step must fail with the message its description
  announces, and a hint. tests/check-must-fail.js runs them (npm run test:must-fail).
  They only read the site, but for one visit to a test page, which the tidy of the build script removes.

  Scenario: A figure with the wrong value
    Fails with: The figure "Visits" reads "5", not "6".
    Given I am a logged in user with the "viewer" user
    When I open the dashboard
    Then the figure "Visits" should read "6"

  Scenario: A row the report does not have
    Fails with: The report lists no row "Social Networks"
    Given I am a logged in user with the "viewer" user
    When I open the "All Channels" report under "Acquisition"
    Then the report should list "Social Networks" with 1 in "Visits"

  Scenario: A row with the wrong count
    Fails with: The row "Campaigns" has 1 in "Visits", not 3.
    Given I am a logged in user with the "viewer" user
    When I open the "All Channels" report under "Acquisition"
    Then the report should list "Campaigns" with 3 in "Visits"

  Scenario: Too few visits in the log
    Fails with: The visits log lists 5 visits, not 4.
    Given I am a logged in user with the "editor" user
    When I open the "Visits Log" report under "Visitors"
    Then the visits log should list 4 visits

  Scenario: A visit the log does not have
    Fails with: The visits log shows no visit with "Campaign: spring-sale".
    Given I am a logged in user with the "editor" user
    When I open the "Visits Log" report under "Visitors"
    Then the visits log should show a visit with "Campaign: spring-sale"

  Scenario: A widget the dashboard does not show
    Fails with: The dashboard shows no widget "Sales Funnel"
    Given I am a logged in user with the "viewer" user
    When I open the dashboard
    Then the dashboard should show the widget "Sales Funnel"

  Scenario: A goal the site does not have
    Fails with: The goals do not list "Newsletter signup"; they list: Contact page
    Given I am a logged in user with the "viewer" user
    Then the goals should list "Newsletter signup"

  Scenario: A website the analytics does not measure
    Fails with: The web analytics does not list the website "Shop"; it lists: Webship test site
    Given I am a logged in user with the "administrator" user
    Then the web analytics should list the website "Shop"

  Scenario: The wrong account
    Fails with: The page is signed in as "viewer", not as the "editor" user (editor).
    Given I am a logged in user with the "viewer" user
    Then I should be logged in with the "editor" user

  Scenario: The wrong IP mask
    Fails with: Visitors' IP addresses are masked by 2 bytes, not 3.
    Given I am a logged in user with the "administrator" user
    Then visitors' IP addresses should be masked by 3 bytes

  Scenario: An opt-out the visitor never made
    Fails with: The test page "privacy.html" says: You are not opted out.
    Given I am not logged in
    Then the test page "privacy.html" should say I am opted out

  Scenario: A recorded visit said not to be
    Fails with: The visit was recorded: the tracker sent 1 request(s) to the analytics.
    Given I am not logged in
    When I visit the test page "index.html"
    Then the visit should not be recorded

  Scenario: A segment the reports are not for
    Fails with: The reports are for the segment "All visits", not "Visits from a campaign".
    Given I am a logged in user with the "viewer" user
    When I open the "Overview" report under "Visitors"
    Then the reports should be for the segment "Visits from a campaign"
