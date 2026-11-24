package dev.caseintake;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.LinkedHashSet;

final class Extraction {
  static ObjectNode build(String id, String text, JsonNode catalog, String model, JsonNode reply) {
    if (!reply.path("cases").isArray() || !reply.path("flags").isArray())
      throw new IllegalArgumentException("Model reply requires cases and flags arrays");
    var out =
        Json.object()
            .put("document_id", id)
            .put("catalog_version", catalog.required("catalog_version").asText())
            .put("model", model);
    var flags = out.putArray("flags");
    reply
        .path("flags")
        .forEach(
            f -> {
              if (f.isTextual()) flags.add(f.asText());
            });
    var evidence = Evidence.index(text);
    if (!evidence.excluded().isEmpty() && !Rules.contains(flags, "embedded_instruction_ignored"))
      flags.add("embedded_instruction_ignored");
    var cases = out.putArray("cases");
    for (var candidate : reply.path("cases")) {
      if (!candidate.path("fields").isObject())
        throw new IllegalArgumentException("Case requires a fields object");
      var c = cases.addObject().put("case_index", cases.size() - 1);
      c.put("label", candidate.path("label").asText("Patient " + cases.size()));
      var fields = c.putObject("fields");
      for (var spec : catalog.required("fields")) {
        String key = spec.required("id").asText();
        fields.set(key, validate(candidate.path("fields").path(key), spec, catalog, evidence));
      }
    }
    if (cases.size() > 1 && !Rules.contains(flags, "multiple_patients"))
      flags.add("multiple_patients");
    return out;
  }

  private static ObjectNode unknown(String note) {
    return Json.object().put("status", "unknown").put("note", note);
  }

  private static ObjectNode validate(
      JsonNode raw, JsonNode spec, JsonNode catalog, Evidence evidence) {
    if (raw.isMissingNode()) return unknown("No value for this field in the recording.");
    if (raw.isNull()) return unknown("The recording withheld this value.");
    if (raw.path("status").asText().equals("unknown"))
      return unknown(raw.path("note").asText("Not stated in the report."));
    boolean conflict = raw.path("status").asText().equals("conflict");
    if (!conflict && !raw.path("status").asText("extracted").equals("extracted"))
      return unknown("Unrecognized recorded status.");
    if (!raw.path("quotes").isArray() || raw.path("quotes").isEmpty())
      return unknown("No supporting source passage.");
    var citations = new LinkedHashSet<Evidence.Span>();
    for (var ref : raw.path("quotes")) {
      var span = evidence.resolve(ref);
      if (span.isEmpty()) return unknown("A recorded citation could not be located unambiguously.");
      citations.add(span.get());
    }
    var result = Json.object();
    if (conflict) {
      if (raw.path("note").asText().isBlank())
        return unknown("Conflicting alternatives lack evidence.");
      result.put("status", "conflict").put("note", raw.get("note").asText());
    } else {
      var value = raw.path("value");
      var problem = Rules.violation(spec, value);
      if (problem.isPresent()) return unknown(problem.get());
      String confidence = raw.path("confidence").asText();
      if (!Rules.contains(catalog.required("confidence_levels"), confidence))
        return unknown("Missing or invalid confidence.");
      result.put("status", "extracted").put("confidence", confidence).set("value", value);
      if (raw.path("note").isTextual()) result.put("note", raw.get("note").asText());
      if (confidence.equals("high")
          && !Confidence.direct(value, citations, spec.path("type").asText())) {
        result.put("confidence", "medium");
        String note = result.path("note").asText();
        result.put(
            "note",
            (note.isBlank() ? "" : note + " ")
                + "The cited wording needs interpretation. Check the proposed value.");
      }
    }
    var spans = result.putArray("provenance");
    citations.forEach(s -> spans.add(evidence.asJson(s)));
    return result;
  }
}
