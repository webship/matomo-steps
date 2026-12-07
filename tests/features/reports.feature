@reports
Feature: The dashboard and the reports
  As a person who reads the analytics of a website
  I want the dashboard and the reports to show what the visitors did
  So that I know where they came from and what they read

  The build sends the same five visits on each of the last seven days: two came directly, two from another website
  (blog.example.org and search.example.com) and one from the campaign "webship-newsletter"; two reached the contact
  page, one searched the site for "analytics". The reports open on yesterday.

  Background:
    Given I am a logged in user with the "viewer" user

  Scenario: The dashboard shows its widgets and yesterday's figures
    When I open the dashboard
    Then the dashboard should show the widget "Visits Overview"
    And the dashboard should show the widget "Visits Over Time"
    And the dashboard should show the widget "Channel Types"
    And the figure "Visits" should read "5"
    And the figure "Pageviews" should read "8"
    And the figure "Searches" should read "1"

  Scenario: The visitors' overview
    When I open the "Overview" report under "Visitors"
    Then the figure "Visits" should read "5"
    And the figure "Bounce Rate" should read "40%"

  Scenario: Where the visitors came from
    When I open the "All Channels" report under "Acquisition"
    Then the report should list "Direct Entry" with 2 in "Visits"
    And the report should list "Websites" with 2 in "Visits"
    And the report should list "Campaigns" with 1 in "Visits"

  Scenario: The websites and the campaign that sent visitors
    When I open the "Websites" report under "Acquisition"
    Then the report should list "blog.example.org"
    And the report should list "search.example.com"
    When I open the "Campaigns" report under "Acquisition"
    Then the report should list "webship-newsletter" with 1 in "Unique visitors"

  Scenario: What the visitors searched the site for
    When I open the "Site Search" report under "Behaviour"
    Then the report should list "analytics"
