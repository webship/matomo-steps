@websites
Feature: Websites and their tracking code
  As the administrator of the web analytics
  I want to add the websites it measures and give each its tracking code
  So that every site's visits are recorded under its own name

  Background:
    Given I am a logged in user with the "administrator" user

  Scenario: The test website and its tracking code
    Then the web analytics should list the website "Webship test site"
    And the tracking code of the website "Webship test site" should load the tracker

  Scenario: Adding a website and deleting it again
    When I add the website "Second test site" for the domain "second.example.org"
    Then the web analytics should list the website "Second test site"
    And the tracking code of the website "Second test site" should load the tracker
    When I delete the website "Second test site"
    Then the web analytics should not list the website "Second test site"
