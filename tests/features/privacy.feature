@privacy
Feature: Privacy
  As the administrator of the web analytics
  I want visitors' IP addresses masked and visitors able to opt out
  So that the analytics respects the people it counts

  Scenario: Visitors' IP addresses are masked, and the mask can change
    Given I am a logged in user with the "administrator" user
    Then visitors' IP addresses should be masked by 2 bytes
    When I mask 3 bytes of visitors' IP addresses
    Then visitors' IP addresses should be masked by 3 bytes
    When I mask 2 bytes of visitors' IP addresses
    Then visitors' IP addresses should be masked by 2 bytes

  Scenario: A visitor opts out, and the next visit is not recorded
    Given I am not logged in
    When I visit the test page "index.html"
    Then the visit should be recorded
    When I opt out of being tracked on the test page "privacy.html"
    Then the test page "privacy.html" should say I am opted out
    When I visit the test page "products.html"
    Then the visit should not be recorded
