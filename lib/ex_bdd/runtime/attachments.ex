defmodule ExBdd.Runtime.Attachments do
  @moduledoc false

  # Attachments that a failing scenario lists in its failure output.

  alias ExBdd.RunCoordinator

  # Until Cucumber Messages land (#28), attachments surface in failure
  # output: a failing step's error lists everything the scenario attached.
  # Only the current attempt's attachments — earlier attempts keep theirs
  # in the coordinator (each retry is its own test case for #28), but
  # listing them here would duplicate the evidence on every retry.
  @spec append_attachments(term(), map()) :: term()
  def append_attachments(error, context) do
    scenario_attachments =
      Enum.filter(RunCoordinator.attachments(), fn attachment ->
        attachment.feature_file == Map.get(context, :feature_file) and
          attachment.scenario_name == Map.get(context, :scenario_name) and
          attachment.attempt == Map.get(context, :retry_attempt)
      end)

    case scenario_attachments do
      [] ->
        error

      attachments ->
        listing = Enum.map_join(attachments, "\n", &format_attachment/1)
        %{error | message: error.message <> "\n\nAttachments:\n\n" <> listing <> "\n"}
    end
  end

  @spec format_attachment(term()) :: String.t()
  def format_attachment(%ExBdd.Attachment{} = attachment) do
    name = if attachment.filename, do: " (#{attachment.filename})", else: ""

    body =
      case attachment.encoding do
        :base64 -> "#{byte_size(Base.decode64!(attachment.body))} bytes, base64-encoded"
        :identity -> truncate(attachment.body, 200)
      end

    "  * #{attachment.media_type}#{name}: #{body}"
  end

  @spec truncate(String.t(), non_neg_integer()) :: String.t()
  def truncate(text, max) do
    if String.length(text) > max, do: String.slice(text, 0, max) <> "…", else: text
  end
end
