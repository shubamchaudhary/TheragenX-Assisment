package dev.caseintake;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import java.util.*;

/**
 * Deterministic checks a reviewer reads before signing a case. Each check is pass, warn or fail;
 * its label states the outcome in plain words ("No duplicate reports found") and its detail, when
 * present, adds one short fact. Every rule reads the catalog, so no field ID is named here: the
 * four minimum case elements are approximated by "each catalog section has an extracted value",
 * which for the supplied catalog means patient, drug, event and report.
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

    var present = new ArrayList<String>();
    var empty = new ArrayList<String>();
    for (var section : catalog.path("sections")) {
      boolean any = false;
      for (var spec : catalog.path("fields"))
        if (spec.path("section").asText().equals(section.path("id").asText())
            && fields.path(spec.path("id").asText()).path("status").asText().equals("extracted"))
          any = true;
      (any ? present : empty).add(section.path("label").asText());
    }
    if (empty.isEmpty())
      add(checks, "case_elements", "pass", list(present) + " details are all present", "");
    else
      add(
          checks,
          "case_elements",
          "fail",
          "Nothing was found for " + list(empty),
          "A case needs patient, reporter, drug and reaction details.");

    var invalid = new ArrayList<String>();
    var missing = new ArrayList<String>();
    for (var spec : catalog.path("fields")) {
      var field = fields.path(spec.path("id").asText());
      if (field.isMissingNode()) missing.add(spec.path("label").asText());
      else if (field.path("status").asText().equals("extracted")
          && Rules.violation(spec, field.path("value")).isPresent())
        invalid.add(spec.path("label").asText());
    }
    if (!invalid.isEmpty())
      add(
          checks,
          "catalog_rules",
          "fail",
          list(invalid) + (invalid.size() == 1 ? " is" : " are") + " not in an allowed form",
          "Edit or reject before signing.");
    else if (!missing.isEmpty())
      add(
          checks,
          "catalog_rules",
          "fail",
          list(missing) + (missing.size() == 1 ? " has" : " have") + " not been read yet",
          "The form changed after this report was processed.");
    else add(checks, "catalog_rules", "pass", "All values are in the expected form", "");

    int quotes = 0;
    var unsupported = new ArrayList<String>();
    for (var spec : catalog.path("fields")) {
      var field = fields.path(spec.path("id").asText());
      if (!field.path("status").asText().equals("extracted")) continue;
      boolean ok = field.path("provenance").size() > 0;
      for (var span : field.path("provenance")) {
        ok &= exact(text, span);
        quotes++;
      }
      if (!ok) unsupported.add(spec.path("label").asText());
    }
    if (unsupported.isEmpty())
      add(
          checks,
          "provenance",
          "pass",
          "Every value is backed by a quote from the report",
          quotes + (quotes == 1 ? " quote" : " quotes") + " matched word for word");
    else
      add(
          checks,
          "provenance",
          "fail",
          "No matching quote for " + list(unsupported),
          "Check these values against the report.");

    var partners = new TreeSet<String>();
    for (var group : duplicates.path("groups"))
      if (Rules.contains(group.path("document_ids"), documentId))
        for (var other : group.path("document_ids"))
          if (!other.asText().equals(documentId)) partners.add(other.asText());
    if (partners.isEmpty()) add(checks, "duplicates", "pass", "No duplicate reports found", "");
    else
      add(
          checks,
          "duplicates",
          "warn",
          "May be the same case as report " + list(new ArrayList<>(partners)),
          "Compare the two before signing.");

    if (Rules.contains(flags, "embedded_instruction_ignored"))
      add(
          checks,
          "instructions",
          "warn",
          "The report contained instructions to software, which were ignored",
          "The original text is shown unchanged.");
    else add(checks, "instructions", "pass", "No hidden instructions in the report", "");

    if (Rules.contains(flags, Scans.FLAG))
      add(
          checks,
          "transcription",
          "warn",
          "This text was read from a scanned page",
          "Compare quotes with the original scan.");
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

  /** "A", "A and B", "A, B and C". */
  private static String list(List<String> items) {
    if (items.size() <= 1) return String.join("", items);
    return String.join(", ", items.subList(0, items.size() - 1))
        + " and "
        + items.get(items.size() - 1);
  }

  private static void add(ArrayNode checks, String id, String status, String label, String detail) {
    checks
        .addObject()
        .put("id", id)
        .put("label", label)
        .put("status", status)
        .put("detail", detail);
  }
}
