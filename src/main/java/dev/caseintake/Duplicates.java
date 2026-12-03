package dev.caseintake;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.IOException;
import java.nio.file.*;
import java.util.*;

/**
 * A conservative candidate finder for this catalog. Independent evidence is required in three
 * sections.
 */
final class Duplicates {
  /** A catalog field on which two reports agree, with the shared value. */
  record Match(String section, String type, String label, JsonNode spec, JsonNode value) {}

  /** A single-case report and its fields. */
  record Candidate(String id, JsonNode fields) {}

  /**
   * Decides whether two cases look like the same patient. Using catalog types and sections only, it
   * needs agreement on an identifier with a pattern plus an age in the same section, a free-text
   * drug in another section, and a shared list item (a reaction) in a third.
   *
   * @return the reason in words, or empty when the evidence is not enough
   */
  static Optional<String> reason(JsonNode catalog, JsonNode left, JsonNode right) {
    List<Match> matches = new ArrayList<>();
    for (var spec : catalog.required("fields")) {
      String id = spec.required("id").asText();
      var a = left.path(id);
      var b = right.path(id);
      if (!a.path("status").asText().equals("extracted")
          || !b.path("status").asText().equals("extracted")) continue;
      if (!a.has("value") || !b.has("value")) continue;
      JsonNode common = commonValue(a.get("value"), b.get("value"));
      if (common != null)
        matches.add(
            new Match(
                spec.path("section").asText(),
                spec.path("type").asText(),
                spec.path("label").asText(id),
                spec,
                common));
    }
    for (var identity : matches) {
      if (!identity.type().equals("string") || !identity.spec().path("validation").has("pattern"))
        continue;
      boolean sameAge =
          matches.stream()
              .anyMatch(m -> m.section().equals(identity.section()) && m.type().equals("integer"));
      if (!sameAge) continue;
      for (var drug : matches) {
        if (drug.section().equals(identity.section())
            || !drug.type().equals("string")
            || drug.spec().has("validation")) continue;
        for (var event : matches) {
          if (event.section().equals(identity.section())
              || event.section().equals(drug.section())
              || !event.type().equals("string_list")) continue;
          return Optional.of(
              "Shared "
                  + identity.label()
                  + " ("
                  + identity.value().asText()
                  + "), age, "
                  + drug.label()
                  + " ("
                  + drug.value().asText()
                  + ") and "
                  + event.label()
                  + " ("
                  + event.value().asText()
                  + ").");
        }
      }
    }
    return Optional.empty();
  }

  /**
   * The shared value: equal scalars, or one item present in both lists (ignoring case); otherwise
   * null.
   */
  private static JsonNode commonValue(JsonNode a, JsonNode b) {
    if (!a.isArray() && !b.isArray()) return a.equals(b) ? a : null;
    if (!a.isArray() || !b.isArray()) return null;
    for (var item : a)
      for (var other : b)
        if (item.isTextual() && item.asText().equalsIgnoreCase(other.asText())) return item;
    return null;
  }

  /**
   * Compares every pair of single-case outputs once and lists the pairs that match. Pairs are never
   * chained, so a match between A and B and between B and C does not join A and C.
   *
   * @return the content of {@code out/duplicates.json}
   */
  static ObjectNode find(Path directory, Set<String> documentIds, JsonNode catalog)
      throws IOException {
    var candidates = new ArrayList<Candidate>();
    for (String id : new TreeSet<>(documentIds)) {
      var file = directory.resolve(id + ".json");
      if (!Files.isRegularFile(file)) continue;
      var cases = Json.read(file).required("cases");
      if (cases.size() == 1) candidates.add(new Candidate(id, cases.get(0).required("fields")));
    }
    var result = Json.object();
    var groups = result.putArray("groups");
    // Report directly supported pairs. Transitive linkage could merge unrelated patients.
    for (int i = 0; i < candidates.size(); i++) {
      var a = candidates.get(i);
      for (var b : candidates.subList(i + 1, candidates.size())) {
        reason(catalog, a.fields(), b.fields())
            .ifPresent(
                why -> {
                  var pair = groups.addObject().put("confidence", "medium").put("reason", why);
                  pair.putArray("document_ids").add(a.id()).add(b.id());
                });
      }
    }
    return result;
  }
}
