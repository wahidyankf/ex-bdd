Feature: Advanced Gherkin features

Background:
  Given a setup with data table
    | key   | value |
    | setup | true  |

# Behaviour: BH-30
# Exemption(e2e): docstrings and tables reach a step only through the step API; alternative-proof: test/integration/behavior/step_arguments_test.exs::a step reads the docstring under it
@e2e-exempt
Scenario: Use docstring in a step
  Given a document with text
    """
    This is a multi-line
    docstring that preserves
    formatting and indentation.
    """
  When I process the document
  Then I should verify it contains "multi-line"

# Behaviour: BH-31
# Exemption(e2e): docstrings and tables reach a step only through the step API; alternative-proof: test/integration/behavior/step_arguments_test.exs::a step reads the data table under it as rows keyed by header
@e2e-exempt
Scenario: Use data table in a step
  Given a table of users
    | username | email            | role  |
    | alice    | alice@email.com  | admin |
    | bob      | bob@email.com    | user  |
    | carol    | carol@email.com  | user  |
  When I search for "alice"
  Then I should find user with email "alice@email.com"

# Behaviour: BH-28
# Exemption(e2e): docstrings and tables reach a step only through the step API; alternative-proof: test/integration/behavior/step_arguments_test.exs::outline placeholders fill a docstring and a data table
@e2e-exempt
Scenario Outline: Placeholders fill a docstring and a data table
  Given I write the greeting:
    """
    Hello <name>, welcome to <place>.
    """
  And the guests are:
    | guest  | city    |
    | <name> | <place> |
  Then the greeting is "Hello <name>, welcome to <place>."
  And the first guest is "<name>" in "<place>"

  Examples:
    | name  | place |
    | Alice | Paris |

# Behaviour: BH-32
# Exemption(e2e): docstrings and tables reach a step only through the step API; alternative-proof: test/integration/behavior/step_arguments_test.exs::a blank table cell reaches the step as an empty string
@e2e-exempt
Scenario: A blank table cell arrives as an empty string
  Given a guest list with a blank nickname:
    | name  | nickname |
    | alice |          |
  Then the first nickname is ""

# Behaviour: BH-33
# Exemption(e2e): docstrings and tables reach a step only through the step API; alternative-proof: test/integration/behavior/table_escapes_test.exs::escaped pipes and newlines in table cells reach the step unescaped
@e2e-exempt
Scenario: Escaped pipes and newlines in table cells
  Given a table with escaped cells:
    | text         |
    | a \| b       |
    | line1\nline2 |
  Then the escaped cells are read
