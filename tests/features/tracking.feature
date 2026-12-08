@tracking
Feature: The tracking code records visits
  As a person who runs a website
  I want each visit to a page with the tracking code recorded
  So that the reports show today's visitors as they come

  The build's visits never reach privacy.html: a visit to it is the run's own. The visits log of the last seven days
  lists the newest visits first.

  Scenario: A visit to a test page shows in the visits log
    When I visit the test page "privacy.html"
    Then the visit should be recorded
    Given I am a logged in user with the "editor" user
    When I choose the date range "Last 7 days"
    And I open the "Visits Log" report under "Visitors"
    Then the visits log should show a visit with "/webship-test/privacy.html"
