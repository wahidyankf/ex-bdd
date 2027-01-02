defmodule Tools.Credo.HermeticUnitTestTest do
  use ExUnit.Case, async: true

  alias Tools.Credo.HermeticUnitTest

  # The check's pure core takes an AST, so no source file is read and no Credo service is started.
  defp violations(source) do
    source
    |> Code.string_to_quoted!()
    |> HermeticUnitTest.violations()
  end

  describe "flags a direct call to an impure API" do
    for {call, trigger} <- [
          {~s|File.read!("notes.txt")|, "File.read!"},
          {"System.tmp_dir!()", "System.tmp_dir!"},
          {"System.unique_integer([:positive])", "System.unique_integer"},
          {"System.monotonic_time(:millisecond)", "System.monotonic_time"},
          {"System.version()", "System.version"},
          {"Elixir.File.exists?(path)", "File.exists?"},
          {":os.type()", ":os.type"},
          {":rand.uniform(10)", ":rand.uniform"},
          {"DateTime.utc_now()", "DateTime.utc_now"},
          {"Process.sleep(1)", "Process.sleep"},
          {":timer.sleep(1)", ":timer.sleep"},
          {":gen_tcp.connect(host, 80, [])", ":gen_tcp.connect"},
          {":httpc.request(url)", ":httpc.request"},
          {"Port.open({:spawn, cmd}, [])", "Port.open"},
          {~s|Path.wildcard("test/**/*.exs")|, "Path.wildcard"},
          {~s|Application.get_env(:ex_bdd, :retry)|, "Application.get_env"},
          {~s|Code.require_file("helper.exs")|, "Code.require_file"},
          {":erlang.monotonic_time()", ":erlang.monotonic_time"}
        ] do
      test "#{trigger}" do
        assert [{1, unquote(trigger)}] = violations(unquote(call))
      end
    end

    test "a call in a pipe" do
      assert [{1, "File.read!"}] = violations("\"notes.txt\" |> File.read!()")
    end

    test "a function capture" do
      assert [{1, "File.exists?"}] = violations("Enum.map(paths, &File.exists?/1)")
    end

    test "a call through the Elixir alias prefix" do
      assert [{1, "File.read!"}] = violations(~s|Elixir.File.read!("notes.txt")|)
    end

    test "every call is reported once, in source order" do
      source = "File.read!(\"a\")\nSystem.tmp_dir!()\nFile.exists?(\"b\")\n"

      assert [{1, "File.read!"}, {2, "System.tmp_dir!"}, {3, "File.exists?"}] = violations(source)
    end
  end

  describe "reports a finding a human can act on" do
    test "reports the line of the call" do
      assert [{3, "File.read!"}] = violations("a = 1\nb = 2\nFile.read!(\"notes.txt\")\n")
    end

    test "the trigger names the API, never the arguments of the call" do
      assert [{1, trigger}] = violations(~s|File.read!("secret-token-value")|)

      assert trigger == "File.read!"
      refute HermeticUnitTest.message(trigger) =~ "secret-token-value"
    end
  end

  describe "flags a change to the global application environment" do
    for {call, trigger} <- [
          {"Application.put_env(:ex_bdd, :retry, 2)", "Application.put_env"},
          {"Application.delete_env(:ex_bdd, :retry)", "Application.delete_env"},
          {"Application.put_all_env([])", "Application.put_all_env"},
          {":application.set_env(:ex_bdd, :retry, 2)", ":application.set_env"},
          {":application.unset_env(:ex_bdd, :retry)", ":application.unset_env"}
        ] do
      test "#{trigger}" do
        assert [{1, unquote(trigger)}] = violations(unquote(call))
      end
    end

    test "even in a module with its own run coordinator" do
      source = """
      defmodule ATest do
        use ExBdd.BehaviorCase
        Application.put_env(:ex_bdd, :retry, 2)
      end
      """

      assert [{3, "Application.put_env"}] = violations(source)
    end
  end

  describe "flags a call that starts or changes the shared run coordinator" do
    for function <- [
          :ensure_started,
          :register_after_all,
          :before_all_context,
          :record_attachment,
          :configure_messages,
          :record_message,
          :flush_messages,
          :run_after_all
        ] do
      test "RunCoordinator.#{function}" do
        source = "ExBdd.RunCoordinator.#{unquote(function)}()"
        trigger = "ExBdd.RunCoordinator.#{unquote(function)}"

        assert [{1, ^trigger}] = violations(source)
      end
    end

    for {name, source} <- [
          {"an alias", "alias ExBdd.RunCoordinator\nRunCoordinator.ensure_started()"},
          {"a renamed alias", "alias ExBdd.RunCoordinator, as: Run\nRun.ensure_started()"},
          {"a grouped alias",
           "alias ExBdd.{Notice, RunCoordinator}\nRunCoordinator.ensure_started()"},
          {"an alias of the namespace", "alias ExBdd, as: B\nB.RunCoordinator.ensure_started()"}
        ] do
      test "through #{name}" do
        assert [{2, "ExBdd.RunCoordinator.ensure_started"}] = violations(unquote(source))
      end
    end

    for {call, trigger} <- [
          {"ExBdd.compile_features!()", "ExBdd.compile_features!"},
          {"ExBdd.Compiler.compile_features!([])", "ExBdd.Compiler.compile_features!"},
          {"ExBdd.Compiler.compile_discovery!(found)", "ExBdd.Compiler.compile_discovery!"},
          {"ExBdd.Compiler.compile_all!(features, registry, [], nil)",
           "ExBdd.Compiler.compile_all!"},
          {"ExBdd.Compiler.compile_feature!(feature, registry, [])",
           "ExBdd.Compiler.compile_feature!"},
          {"ExBdd.Compiler.Run.compile_all!(features, registry, [], nil)",
           "ExBdd.Compiler.Run.compile_all!"},
          {"ExBdd.Compiler.Run.compile_discovery!(found)",
           "ExBdd.Compiler.Run.compile_discovery!"},
          {"GenServer.stop(ExBdd.RunCoordinator)", "GenServer.stop"},
          {"GenServer.call(ExBdd.RunCoordinator, :run_id)", "GenServer.call"},
          {"GenServer.cast(ExBdd.RunCoordinator, :reset)", "GenServer.cast"},
          {":sys.replace_state(ExBdd.RunCoordinator, change)", ":sys.replace_state"}
        ] do
      test "#{call}" do
        assert [{1, unquote(trigger)}] = violations(unquote(call))
      end
    end

    for using <- ["ExBdd.BehaviorCase", "ExBdd.BehaviorCase.IsolatedCoordinator"] do
      test "is allowed in a module that uses #{using}, nested modules included" do
        source = """
        defmodule ATest do
          use #{unquote(using)}

          defmodule Hooks do
            def reset, do: ExBdd.RunCoordinator.ensure_started()
          end

          ExBdd.RunCoordinator.ensure_started()
        end
        """

        assert [] = violations(source)
      end
    end

    test "is still flagged in a sibling of an isolated module" do
      source = """
      defmodule ATest do
        use ExBdd.BehaviorCase.IsolatedCoordinator
      end

      defmodule BTest do
        ExBdd.RunCoordinator.ensure_started()
      end
      """

      assert [{6, "ExBdd.RunCoordinator.ensure_started"}] = violations(source)
    end

    for call <- [
          "ExBdd.RunCoordinator.run_id()",
          "ExBdd.RunCoordinator.attachments()",
          "GenServer.stop(MyServer)"
        ] do
      test "leaves #{call} alone" do
        assert [] = violations(unquote(call))
      end
    end
  end

  describe "resolves an alias only in its lexical scope" do
    @coordinator "alias ExBdd.RunCoordinator"
    @other "alias MyApp.RunCoordinator"

    for {order, first, second, line} <- [
          {"before", @coordinator, @other, 3},
          {"after", @other, @coordinator, 8}
        ] do
      test "in the module that declares it, with the coordinator alias #{order} the other" do
        source = """
        defmodule ATest do
          #{unquote(first)}
          def a, do: RunCoordinator.ensure_started()
        end

        defmodule BTest do
          #{unquote(second)}
          def b, do: RunCoordinator.ensure_started()
        end
        """

        assert [{unquote(line), "ExBdd.RunCoordinator.ensure_started"}] = violations(source)
      end
    end

    test "after its declaration, not before it" do
      source = """
      RunCoordinator.ensure_started()
      alias ExBdd.RunCoordinator
      RunCoordinator.ensure_started()
      """

      assert [{3, "ExBdd.RunCoordinator.ensure_started"}] = violations(source)
    end

    test "inside the module around it, nested modules included" do
      source = """
      defmodule ATest do
        alias ExBdd.RunCoordinator

        defmodule Hooks do
          def reset, do: RunCoordinator.ensure_started()
        end
      end

      RunCoordinator.ensure_started()
      """

      assert [{5, "ExBdd.RunCoordinator.ensure_started"}] = violations(source)
    end

    for {scope, source, line} <- [
          {"function",
           """
           def a do
             alias ExBdd.RunCoordinator
             RunCoordinator.ensure_started()
           end

           def b, do: RunCoordinator.ensure_started()
           """, 3},
          {"do block",
           """
           if ready? do
             alias ExBdd.RunCoordinator
             RunCoordinator.ensure_started()
           else
             RunCoordinator.ensure_started()
           end
           """, 3},
          {"clause",
           """
           case x do
             :a ->
               alias ExBdd.RunCoordinator
               RunCoordinator.ensure_started()

             :b ->
               RunCoordinator.ensure_started()
           end
           """, 4}
        ] do
      test "and not beyond its #{scope}" do
        assert [{unquote(line), "ExBdd.RunCoordinator.ensure_started"}] =
                 violations(unquote(source))
      end
    end

    test "when the alias in a module body names what the module uses" do
      source = """
      defmodule ATest do
        alias ExBdd.BehaviorCase, as: Case
        use Case

        ExBdd.RunCoordinator.ensure_started()
      end
      """

      assert [] = violations(source)
    end
  end

  describe "resolves an alias declared through another alias" do
    for {name, source} <- [
          {"a single alias", "alias B.RunCoordinator\nRunCoordinator.ensure_started()"},
          {"a renamed alias", "alias B.RunCoordinator, as: Run\nRun.ensure_started()"},
          {"a grouped alias", "alias B.{Notice, RunCoordinator}\nRunCoordinator.ensure_started()"}
        ] do
      test "in #{name}" do
        source = "alias ExBdd, as: B\n" <> unquote(source)

        assert [{3, "ExBdd.RunCoordinator.ensure_started"}] = violations(source)
      end
    end

    for {name, declaration} <- [
          {"a single alias", "alias B.BehaviorCase"},
          {"a renamed alias", "alias B.BehaviorCase, as: BehaviorCase"},
          {"a grouped alias", "alias B.{BehaviorCase}"}
        ] do
      test "when a module uses an isolating module reached through #{name}" do
        source = """
        defmodule ATest do
          alias ExBdd, as: B
          #{unquote(declaration)}
          use BehaviorCase

          ExBdd.RunCoordinator.ensure_started()
        end
        """

        assert [] = violations(source)
      end
    end
  end

  describe "leaves pure calls alone" do
    for call <- [
          "Enum.map([1], &(&1 + 1))",
          ~s|String.split("a,b", ",")|,
          ~s|Path.join("a", "b")|,
          ~s|Path.expand("a")|,
          "Map.fetch!(%{a: 1}, :a)",
          "Module.concat([A, B])",
          ":erlang.system_info(:schedulers)",
          ~s|MyApp.File.read!("x")|,
          ~s|read!("x")|
        ] do
      test "#{call}" do
        assert [] = violations(unquote(call))
      end
    end
  end
end
