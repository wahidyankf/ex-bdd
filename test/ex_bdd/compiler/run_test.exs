defmodule ExBdd.Compiler.RunTest do
  use ExUnit.Case, async: false
  use ExBdd.BehaviorCase.IsolatedCoordinator

  alias ExBdd.Compiler
  alias ExBdd.Compiler.Run
  alias ExBdd.Discovery.DiscoveryResult
  alias ExBdd.StepRegistry

  setup do
    {:ok, registry: StepRegistry.new([])}
  end

  test "a discovery with no features compiles no modules", %{registry: registry} do
    discovery = %DiscoveryResult{features: [], step_registry: registry, hook_modules: []}

    assert Run.compile_discovery!(discovery) == []
    assert Compiler.compile_discovery!(discovery) == []
  end

  test "compile_all!/4 with no features compiles no modules and records no messages", %{
    registry: registry
  } do
    assert Run.compile_all!([], registry, [], nil) == []
  end
end
