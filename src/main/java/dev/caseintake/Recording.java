package dev.caseintake;

import com.fasterxml.jackson.databind.JsonNode;
import java.io.IOException;
import java.nio.file.Path;

/**
 * Replay ignores the old catalog deliberately. Extraction validates the response against today's
 * catalog.
 */
final class Recording implements LanguageModel {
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
    var reply = reply(record, fixture);
    Canonicalization.apply(reply, input.required("catalog"), evidence);
    return new Prediction(
        record.required("provider").asText()
            + "/"
            + record.required("request").required("model").asText(),
        reply);
  }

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

  /** The JSON content of the final successful chat completion in a recording. */
  static JsonNode reply(JsonNode record, Path fixture) throws IOException {
    var attempts = record.required("attempts");
    var last = attempts.path(attempts.size() - 1);
    if (last.path("status").asInt() != 200)
      throw new IOException("Recording has no successful final response: " + fixture);
    var body = last.required("body");
    var envelope = body.isTextual() ? Json.parse(body.asText()) : body;
    var choice = envelope.required("choices").required(0);
    if ("length".equals(choice.path("finish_reason").asText()))
      throw new IOException("Model response exceeded token budget");
    return Json.parse(choice.required("message").required("content").asText());
  }
}
