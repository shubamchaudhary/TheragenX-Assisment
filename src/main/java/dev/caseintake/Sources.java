package dev.caseintake;

import java.io.IOException;
import java.nio.file.*;
import java.security.*;
import java.util.*;

/** Finds report files and reads their text exactly, with a digest that identifies each source. */
final class Sources {
  /** A report's text and the SHA-256 (hex) of the bytes it was read from. */
  record SourceText(String text, String digest) {}

  /**
   * Reads a TXT report with strict UTF-8 decoding, so the text is never silently altered.
   *
   * @param path the report file
   * @return the text and the digest of its bytes; empty for a PDF, or for bytes that are not valid
   *     UTF-8
   */
  static Optional<SourceText> read(Path path) throws IOException {
    if (!path.toString().endsWith(".txt")) return Optional.empty();
    byte[] bytes = Files.readAllBytes(path);
    try {
      String text =
          java.nio.charset.StandardCharsets.UTF_8
              .newDecoder()
              .decode(java.nio.ByteBuffer.wrap(bytes))
              .toString();
      return Optional.of(new SourceText(text, digest(bytes)));
    } catch (java.nio.charset.CharacterCodingException unsupportedEncoding) {
      return Optional.empty();
    }
  }

  /** The SHA-256 of {@code bytes} as lower-case hex. */
  static String digest(byte[] bytes) {
    try {
      return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  /**
   * Finds every TXT and PDF report under {@code root}, in sorted order. The document ID is the file
   * name without its extension; a TXT wins over a PDF with the same name.
   *
   * @return document ID to file
   * @throws IOException for a blank name, the reserved name {@code duplicates}, or the same ID in
   *     two folders
   */
  static Map<String, Path> discover(Path root) throws IOException {
    var sources = new TreeMap<String, Path>();
    try (var paths = Files.walk(root)) {
      for (Path p : paths.filter(Files::isRegularFile).sorted().toList()) {
        var name = p.getFileName().toString();
        if (!name.endsWith(".txt") && !name.endsWith(".pdf")) continue;
        String id = name.substring(0, name.length() - 4);
        if (id.isBlank()) throw new IOException("Document needs a filename before its extension.");
        if (id.equalsIgnoreCase("duplicates"))
          throw new IOException("Report name duplicates is reserved for the comparison index.");
        var other = sources.get(id);
        if (other != null && !p.getParent().equals(other.getParent()))
          throw new IOException("Duplicate document id " + id);
        if (other == null || name.endsWith(".txt")) sources.put(id, p);
      }
    }
    return sources;
  }
}
