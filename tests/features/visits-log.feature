@visits-log
Feature: The visits log
  As a person who reads the analytics of a website
  I want to see each visit with where it came from and what it did
  So that I can follow a visitor's way through the site

  Background:
    Given I am a logged in user with the "editor" user

  Scenario: Yesterday's visits, one by one
    When I open the "Visits Log" report under "Visitors"
    Then the visits log should list 5 visits
    And the visits log should show a visit with "Campaign: webship-newsletter" and "Contact page"
    And the visits log should show a visit with "blog.example.org"
    And the visits log should show a visit with "Germany" and "search.example.com"
