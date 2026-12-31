defmodule ExBdd.Messages.RunTimeDefaultsTest do
  use ExUnit.Case, async: true

  alias ExBdd.Messages.RunTime

  test "test_step_result/2 without a message has no message field" do
    result = RunTime.test_step_result(:passed, 5)

    assert %{status: "PASSED"} = result
    refute Map.has_key?(result, :message)
  end
end
