package dev.caseintake;

import com.fasterxml.jackson.databind.JsonNode;
import java.io.IOException;
import java.nio.file.Path;

/**
 * Replay ignores the old catalog deliberately. Extraction validates the response against today's
 * catalog.
 */
final class Recording implements LanguageModel {
  /**
   * Replays an extraction from its fixture. It checks that the source digest and every numbered
   * passage still match the recording, so a citation can never point at different text, then
   * returns the last successful reply with fields keyed by ID and dotted initials made compact.
   *
   * @throws IOException when the source, the passages or the repair selector differ from the
   *     recording, or the recording has no successful answer
   */
  public Prediction predict(
      Path fixture, String digest, JsonNode catalog, String text, Selector selector)
      throws IOException {
    JsonNode record = Json.read(fixture);
    if (!record.required("source_sha256").asText().equals(digest))
      throw new IOException("Source differs from the recording for " + fixture.getFileName());
    var input = Json.parse(record.at("/request/messages/1/content").asText());
    if (selector != null
        && !record.at("/request/messages/2/content").asText().equals(Prompt.focusMessage(selector)))
      throw new IOException("Case selector differs from its repair recording: " + fixture);
    var numbered = input.required("report");
    var evidence = Evidence.index(text);
    var passages = evidence.passages();
    if (numbered.size() != passages.size())
      throw new IOException("Passage count differs from the recording: " + fixture);
    for (int i = 0; i < passages.size(); i++) {
      var saved = numbered.get(i);
      if (saved.path("id").asInt() != i + 1
          || !saved.path("text").asText().equals(evidence.modelText(i)))
        throw new IOException(
            "Source passage " + (i + 1) + " differs from the recording: " + fixture);
    }
    var reply = keyedFields(reply(record, fixture), fixture);
    Canonicalization.apply(reply, input.required("catalog"), evidence);
    return new Prediction(
        record.required("provider").asText()
            + "/"
            + record.required("request").required("model").asText(),
        reply);
  }

  /**
   * The recorded transcript of a scanned report.
   *
   * @throws java.nio.file.NoSuchFileException when there is no recording, which the caller treats
   *     as "no text"
   */
  @Override
  public String transcribe(Path fixture, String digest, java.util.List<byte[]> pages)
      throws IOException {
    if (!java.nio.file.Files.exists(fixture))
      throw new java.nio.file.NoSuchFileException(fixture.toString());
    JsonNode record = Json.read(fixture);
    if (!record.required("source_sha256").asText().equals(digest))
      throw new IOException("Scanned report differs from the recording " + fixture.getFileName());
    return Scans.transcript(record, fixture);
  }

  /**
   * The prompt asks for fields as an array of objects with an "id", which keeps list values inside
   * their own object. Earlier recordings key fields by id. Both reach extraction keyed by id; an
   * array item without a textual id, or a repeated id, is a visible failure.
   */
  static JsonNode keyedFields(JsonNode reply, Path fixture) throws IOException {
    for (var c : reply.path("cases")) {
      if (!(c instanceof com.fasterxml.jackson.databind.node.ObjectNode patient)
          || !c.path("fields").isArray()) continue;
      var keyed = Json.object();
      for (var item : c.get("fields")) {
        if (!(item instanceof com.fasterxml.jackson.databind.node.ObjectNode field)
            || !field.path("id").isTextual())
          throw new IOException("A field proposal lacks an id: " + fixture.getFileName());
        String id = field.get("id").asText();
        if (keyed.has(id))
          throw new IOException("The reply repeats field " + id + ": " + fixture.getFileName());
        var entry = field.deepCopy();
        entry.remove("id");
        keyed.set(id, entry);
      }
      patient.set("fields", keyed);
    }
    return reply;
  }

  /** The JSON content of the final successful chat completion in a recording. */
  static JsonNode reply(JsonNode record, Path fixture) throws IOException {
    return Json.parse(content(record, fixture));
  }

  /** The text delta of one server-sent event line, or null when the line carries none. */
  static String delta(String line) {
    if (!line.startsWith("data:")) return null;
    String data = line.substring(5).strip();
    if (data.isEmpty() || data.equals("[DONE]")) return null;
    try {
      var content = Json.parse(data).at("/choices/0/delta/content");
      return content.isTextual() ? content.asText() : null;
    } catch (IllegalArgumentException notJson) {
      return null;
    }
  }

  /**
   * The text deltas of a recorded stream, in order, after checking that it finished normally. A
   * recording made without streaming yields its whole content as one delta.
   */
  static java.util.List<String> deltas(JsonNode record, Path fixture) throws IOException {
    var attempts = record.required("attempts");
    var last = attempts.path(attempts.size() - 1);
    var body = last.path("body");
    if (last.path("status").asInt() != 200 || !body.isTextual()
        || !body.asText().startsWith("data:"))
      return java.util.List.of(content(record, fixture));
    var deltas = new java.util.ArrayList<String>();
    String finish = "";
    for (String line : body.asText().split("\n")) {
      String delta = delta(line);
      if (delta != null) deltas.add(delta);
      if (line.startsWith("data:") && !line.contains("[DONE]")) {
        try {
          var reason = Json.parse(line.substring(5).strip()).at("/choices/0/finish_reason");
          if (reason.isTextual()) finish = reason.asText();
        } catch (IllegalArgumentException ignored) {
        }
      }
    }
    if (finish.equals("length")) throw new IOException("Model response exceeded token budget");
    if (finish.isEmpty()) throw new IOException("The recorded stream did not finish: " + fixture);
    return deltas;
  }

  /** The text content of the final successful chat completion in a recording. */
  static String content(JsonNode record, Path fixture) throws IOException {
    var attempts = record.required("attempts");
    var last = attempts.path(attempts.size() - 1);
    if (last.path("status").asInt() != 200)
      throw new IOException("Recording has no successful final response: " + fixture);
    var body = last.required("body");
    if (body.isTextual() && body.asText().startsWith("data:"))
      return String.join("", deltas(record, fixture));
    var envelope = body.isTextual() ? Json.parse(body.asText()) : body;
    var choice = envelope.required("choices").required(0);
    if ("length".equals(choice.path("finish_reason").asText()))
      throw new IOException("Model response exceeded token budget");
    return choice.required("message").required("content").asText();
  }
}
