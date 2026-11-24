package dev.caseintake;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.nio.file.Path;
import java.util.stream.StreamSupport;

/** One scoped retry for a case whose model values were emitted without field envelopes. */
final class CaseRepair {
  static void apply(
      LanguageModel model,
      JsonNode reply,
      Path fixtures,
      String id,
      String digest,
      JsonNode catalog,
      String text)
      throws Exception {
    var cases = reply.path("cases");
    for (int i = 0; i < cases.size(); i++) {
      var patient = cases.get(i);
      if (!(patient.path("fields") instanceof ObjectNode fields)) continue;
      boolean malformed =
          StreamSupport.stream(fields.spliterator(), false)
              .anyMatch(f -> !f.isObject() && !f.isNull());
      if (!malformed) continue;
      var selector =
          new LanguageModel.Selector(i, patient.path("label").asText("Patient " + (i + 1)));
      var file = fixtures.resolve("repairs").resolve(id).resolve("case-" + i + ".json");
      var repaired = model.predict(file, digest, catalog, text, selector).reply().path("cases");
      if (repaired.size() != 1
          || !repaired.path(0).path("label").asText().equalsIgnoreCase(selector.label())) {
        System.err.println(
            "Repair did not identify the requested case in "
                + id
                + ". Uncited values will be unknown.");
        continue;
      }
      var source = Evidence.index(text);
      for (var entry : repaired.path(0).path("fields").properties()) {
        var original = fields.path(entry.getKey());
        if (original.isMissingNode() || original.isNull() || original.isObject()) continue;
        if (!(entry.getValue() instanceof ObjectNode grounded)) continue;
        fields.set(entry.getKey(), reconcile(original, grounded, source));
      }
    }
  }

  private static JsonNode reconcile(JsonNode original, ObjectNode grounded, Evidence source) {
    if (original.equals(grounded.path("value"))) return grounded;
    var passages =
        StreamSupport.stream(grounded.path("quotes").spliterator(), false)
            .map(source::resolve)
            .flatMap(java.util.Optional::stream)
            .toList();
    if ((original.isTextual() || original.isArray())
        && Confidence.direct(original, passages, "literal")) {
      var result = grounded.deepCopy();
      result.set("value", original);
      result
          .put("confidence", "low")
          .put("note", "The readings differ. The original term is present in the cited passage.");
      return result;
    }
    return Json.object()
        .put("status", "unknown")
        .put("note", "The two model readings disagree about this value.");
  }
}
