defmodule ExBdd.Messages.Meta do
  @moduledoc false

  # Validated against the pinned upstream schema in test/fixtures/messages/.
  @protocol_version "34.2.1"

  @spec build(String.t(), {atom(), atom()}) :: ExBdd.Messages.envelope()
  def build(runtime_version, os_type) do
    {_family, os_name} = os_type

    %{
      meta: %{
        protocolVersion: @protocol_version,
        implementation: %{name: "ex-bdd", version: implementation_version()},
        runtime: %{name: "Elixir", version: runtime_version},
        os: %{name: to_string(os_name)},
        cpu: %{name: cpu_name()}
      }
    }
  end

  @doc false
  @spec runtime_version() :: String.t()
  def runtime_version, do: System.version()

  defp implementation_version do
    case Application.spec(:ex_bdd, :vsn) do
      nil -> "unknown"
      vsn -> to_string(vsn)
    end
  end

  defp cpu_name do
    :system_architecture
    |> :erlang.system_info()
    |> to_string()
    |> String.split("-")
    |> hd()
  end
end
