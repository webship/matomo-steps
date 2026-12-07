@dates-and-segments
Feature: Date ranges and segments
  As a person who reads the analytics of a website
  I want to choose the days the reports cover and the visits they count
  So that I can compare a week with a day, and a campaign with every visit

  The build sends five visits on each of the seven days before today, and none today. "Last 7 days" is today and the
  six days before it: 30 visits.

  Background:
    Given I am a logged in user with the "viewer" user

  Scenario: The last seven days
    When I open the dashboard
    And I choose the date range "Last 7 days"
    Then the figure "Visits" should read "30"

  Scenario: Only the visits from a campaign
    When I open the "Overview" report under "Visitors"
    And I choose the segment "Visits from a campaign"
    Then the reports should be for the segment "Visits from a campaign"
    And the figure "Visits" should read "1"
    When I choose the segment "All visits"
    Then the figure "Visits" should read "5"
