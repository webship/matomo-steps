@session
Feature: Signing in to the web analytics
  As a person who reads the analytics of a website
  I want to sign in with my own account and out again
  So that the reports are mine to read and nobody else's

  Scenario Outline: Each account signs in through the sign-in form
    When I log in with the "<account>" user
    Then I should be logged in with the "<account>" user

    Examples:
      | account       |
      | administrator |
      | editor        |
      | viewer        |

  Scenario: A wrong password is refused
    Given I am not logged in
    Then the web analytics should refuse "viewer" with a wrong password

  Scenario: Signing out
    Given I am a logged in user with the "editor" user
    When I sign out of the web analytics
    Then I should be signed out of the web analytics

  Scenario: The reports load nothing from another site
    Given I am a logged in user with the "administrator" user
    When I open the dashboard
    Then the dashboard should show the widget "Visits Overview"
    And the web analytics should make no outside requests
