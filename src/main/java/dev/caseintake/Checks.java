package dev.caseintake;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.*;

/**
 * Deterministic checks a reviewer sees before signing a case, in the order of the review flow.
 * Each is pass, warn or fail with a plain-language detail. Every rule reads the catalog, so no field
 * ID is named here: the four minimum case elements are approximated by "each catalog section has
 * an extracted value", which for the supplied catalog means patient, drug, event and report.
 */
final class Checks {
  private Checks() {}

  static ArrayNode forCase(
      String documentId,
      JsonNode catalog,
      JsonNode patient,
      String text,
      JsonNode flags,
      JsonNode duplicates) {
    var checks = Json.array();
    var fields = patient.path("fields");

    var empty = new ArrayList<String>();
    for (var section : catalog.path("sections")) {
      boolean any = false;
      for (var spec : catalog.path("fields"))
        if (spec.path("section").asText().equals(section.path("id").asText())
            && fields.path(spec.path("id").asText()).path("status").asText().equals("extracted"))
          any = true;
      if (!any) empty.add(section.path("label").asText());
    }
    add(
        checks,
        "case_elements",
        "Minimum case elements",
        empty.isEmpty() ? "pass" : "fail",
        empty.isEmpty()
            ? "Every catalog section has an extracted value."
            : "No extracted value in " + String.join(", ", empty) + ".");

    var invalid = new ArrayList<String>();
    var missing = new ArrayList<String>();
    for (var spec : catalog.path("fields")) {
      var field = fields.path(spec.path("id").asText());
      if (field.isMissingNode()) missing.add(spec.path("label").asText());
      else if (field.path("status").asText().equals("extracted")
          && Rules.violation(spec, field.path("value")).isPresent())
        invalid.add(spec.path("label").asText());
    }
    add(
        checks,
        "catalog_rules",
        "Values pass the active catalog",
        invalid.isEmpty() && missing.isEmpty() ? "pass" : "fail",
        !invalid.isEmpty()
            ? "Fails a catalog rule: " + String.join(", ", invalid) + "."
            : !missing.isEmpty()
                ? "Not evaluated under this catalog: " + String.join(", ", missing) + "."
                : "Types, options, ranges and patterns all hold.");

    int cited = 0;
    var ungrounded = new ArrayList<String>();
    for (var spec : catalog.path("fields")) {
      var field = fields.path(spec.path("id").asText());
      if (!field.path("status").asText().equals("extracted")) continue;
      boolean ok = field.path("provenance").size() > 0;
      for (var span : field.path("provenance")) {
        ok &= exact(text, span);
        cited++;
      }
      if (!ok) ungrounded.add(spec.path("label").asText());
    }
    add(
        checks,
        "provenance",
        "Every value cites the report exactly",
        ungrounded.isEmpty() ? "pass" : "fail",
        ungrounded.isEmpty()
            ? cited + " cited passages match the source text."
            : "Citation missing or not found for " + String.join(", ", ungrounded) + ".");

    var partners = new TreeSet<String>();
    for (var group : duplicates.path("groups"))
      if (Rules.contains(group.path("document_ids"), documentId))
        for (var other : group.path("document_ids"))
          if (!other.asText().equals(documentId)) partners.add(other.asText());
    add(
        checks,
        "duplicates",
        "Duplicate search",
        partners.isEmpty() ? "pass" : "warn",
        partners.isEmpty()
            ? "No other report matches this case."
            : "Possible duplicate of " + String.join(", ", partners) + ". Compare before signing.");

    boolean masked = Rules.contains(flags, "embedded_instruction_ignored");
    add(
        checks,
        "instructions",
        "Report text treated as data",
        masked ? "warn" : "pass",
        masked
            ? "A paragraph addressed to automated systems was withheld from the model."
            : "No instructions addressed to automated systems.");

    if (Rules.contains(flags, Scans.FLAG))
      add(
          checks,
          "transcription",
          "Source is a machine transcription",
          "warn",
          "The text was read from a scan. Compare quotes with the original.");
    return checks;
  }

  /** The cited span is exactly the quote, in code points, as the reviewer will see it. */
  static boolean exact(String text, JsonNode span) {
    int start = span.path("start").asInt(-1), end = span.path("end").asInt(-1);
    int length = text.codePointCount(0, text.length());
    if (start < 0 || end <= start || end > length) return false;
    String slice =
        text.substring(text.offsetByCodePoints(0, start), text.offsetByCodePoints(0, end));
    return slice.equals(span.path("quote").asText());
  }

  private static void add(ArrayNode checks, String id, String label, String status, String detail) {
    ObjectNode check = checks.addObject();
    check.put("id", id).put("label", label).put("status", status).put("detail", detail);
  }
}
