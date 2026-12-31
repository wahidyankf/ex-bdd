defmodule ExBdd.Gherkin.MarkdownCorpusTest do
  # Sync: the events of a nested run are read from the shared Collector, so no
  # async test may run beside it.
  use ExUnit.Case, async: false

  describe "Markdown feature files in a corpus" do
    # @scenario specs/behaviours/markdown_feature_files.feature: Markdown features are found and run like plain ones
    test "Markdown features are found and run like plain ones" do
      path = ExBdd.MarkdownFixture.path()

      discovered = ExBdd.Discovery.discover(features: [path], steps: [], support: [])
      assert [feature] = discovered.features
      assert feature.name == "Markdown feature files"

      run =
        ExBdd.BehaviorCase.run_feature(ExBdd.MarkdownFixture.source(),
          steps: [ExBdd.MarkdownFixture.Steps],
          file: ExBdd.BehaviorCase.unique_markdown_path()
        )

      # Three steps in the first scenario and one per outline row. The count is by
      # event, since a nested run also reports the modules other tests left pending.
      assert ExBdd.BehaviorCase.count(run.events, :fixture_step) == 5
    end
  end
end
