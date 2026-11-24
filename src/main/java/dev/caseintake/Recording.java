package dev.caseintake;

import com.fasterxml.jackson.databind.JsonNode;
import java.io.IOException;
import java.nio.file.Path;

/**
 * Replay ignores the old catalog deliberately. Extraction validates the response against today's
 * catalog.
 */
final class Recording implements LanguageModel {
  public Prediction predict(Path fixture, String digest, JsonNode catalog, String text)
      throws IOException {
    JsonNode record = Json.read(fixture);
    if (!record.required("source_sha256").asText().equals(digest))
      throw new IOException("Source differs from the recording for " + fixture.getFileName());
    var attempts = record.required("attempts");
    var last = attempts.path(attempts.size() - 1);
    if (last.path("status").asInt() != 200)
      throw new IOException("Recording has no successful final response: " + fixture);
    var body = last.required("body");
    var envelope = body.isTextual() ? Json.parse(body.asText()) : body;
    var choice = envelope.required("choices").required(0);
    if ("length".equals(choice.path("finish_reason").asText()))
      throw new IOException("Model response exceeded token budget");
    var reply = Json.parse(choice.required("message").required("content").asText());
    return new Prediction(
        record.required("provider").asText()
            + "/"
            + record.required("request").required("model").asText(),
        reply);
  }
}
