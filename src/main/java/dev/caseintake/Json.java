package dev.caseintake;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.util.DefaultIndenter;
import com.fasterxml.jackson.core.util.DefaultPrettyPrinter;
import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.*;
import java.io.IOException;
import java.nio.file.*;

/** Jackson helpers: strict parsing, and atomic writes with two-space indent and LF line endings. */
public final class Json {
  /** Rejects trailing content and duplicate keys, so an ambiguous reply is never half-read. */
  static final ObjectMapper MAPPER =
      new ObjectMapper()
          .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
          .enable(DeserializationFeature.FAIL_ON_READING_DUP_TREE_KEY);
  /** Pretty-prints with the same bytes on every platform. */
  private static final ObjectWriter FILE_WRITER =
      MAPPER.writer(new DefaultPrettyPrinter().withObjectIndenter(new DefaultIndenter("  ", "\n")));

  private Json() {}

  /** A new, empty JSON object. */
  static ObjectNode object() {
    return MAPPER.createObjectNode();
  }

  /** A new, empty JSON array. */
  static ArrayNode array() {
    return MAPPER.createArrayNode();
  }

  /**
   * Parses JSON text.
   *
   * @throws IllegalArgumentException when the text is not valid JSON
   */
  static JsonNode parse(String text) {
    try {
      return MAPPER.readTree(text);
    } catch (JsonProcessingException e) {
      throw new IllegalArgumentException("Invalid JSON", e);
    }
  }

  /** Reads and parses a JSON file. */
  static JsonNode read(Path file) throws IOException {
    return MAPPER.readTree(file.toFile());
  }

  /**
   * Writes JSON through a temporary file and an atomic move, so a reader never sees half a file.
   * Missing folders are created.
   */
  static void write(Path file, JsonNode json) throws IOException {
    var parent = file.toAbsolutePath().getParent();
    Files.createDirectories(parent);
    var tmp = Files.createTempFile(parent, ".writing-", ".tmp");
    try {
      FILE_WRITER.writeValue(tmp.toFile(), json);
      Files.move(tmp, file, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
    } finally {
      Files.deleteIfExists(tmp);
    }
  }
}
