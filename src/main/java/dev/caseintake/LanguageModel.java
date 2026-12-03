package dev.caseintake;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.file.Path;

/**
 * The port between the pipeline and a language model. Every call names the fixture that records it:
 * {@link HttpModel} sends the request and records it, {@link Recording} reads it back.
 */
interface LanguageModel {
  /** A reply (cases and flags, with fields keyed by ID) and the model that produced it. */
  record Prediction(String model, JsonNode reply) {}

  /** Picks one patient for a repair request: its case index and label. */
  record Selector(int index, String label) {}

  /** Proposes values for every case in the report; see the five-argument form. */
  default Prediction predict(Path fixture, String digest, JsonNode catalog, String text)
      throws Exception {
    return predict(fixture, digest, catalog, text, null);
  }

  /**
   * Proposes field values for a report.
   *
   * @param fixture the recording of this exchange
   * @param digest SHA-256 of the source, checked against the recording
   * @param catalog the active catalog
   * @param text the source text
   * @param selector one patient to re-extract, or null for all
   * @return the reply with fields keyed by ID, and the model name
   */
  Prediction predict(Path fixture, String digest, JsonNode catalog, String text, Selector selector)
      throws Exception;

  /** A verbatim transcript of scanned page images. The digest identifies the original file. */
  default String transcribe(Path fixture, String digest, java.util.List<byte[]> pages)
      throws Exception {
    throw new java.io.IOException("This provider cannot read scanned pages.");
  }
}
