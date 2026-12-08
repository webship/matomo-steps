@goals
Feature: Goals
  As a person who runs a website
  I want to set the goals its visitors reach and read their conversions
  So that I know whether the site does what it is for

  Scenario: The goals of the site
    Given I am a logged in user with the "viewer" user
    Then the goals should list "Contact page"

  Scenario: Adding a goal and deleting it again
    Given I am a logged in user with the "editor" user
    When I add the goal "Products page" for visits to pages whose URL contains "products.html"
    Then the goals should list "Products page"
    When I delete the goal "Products page"
    Then the goals should not list "Products page"

  Scenario: An account that may only view adds no goal
    Given I am a logged in user with the "viewer" user
    When I open the "Manage Goals" report under "Goals"
    Then the web analytics should not offer "Add a new goal"
