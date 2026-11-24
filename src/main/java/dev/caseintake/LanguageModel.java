package dev.caseintake;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.file.Path;

interface LanguageModel {
  record Prediction(String model, JsonNode reply) {}

  record Selector(int index, String label) {}

  default Prediction predict(Path fixture, String digest, JsonNode catalog, String text)
      throws Exception {
    return predict(fixture, digest, catalog, text, null);
  }

  Prediction predict(Path fixture, String digest, JsonNode catalog, String text, Selector selector)
      throws Exception;

  /** A verbatim transcript of scanned page images. The digest identifies the original file. */
  default String transcribe(Path fixture, String digest, java.util.List<byte[]> pages)
      throws Exception {
    throw new java.io.IOException("This provider cannot read scanned pages.");
  }
}
