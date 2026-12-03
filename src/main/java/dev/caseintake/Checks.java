package dev.caseintake;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import java.util.*;

/**
 * Deterministic checks a reviewer reads before signing a case. Each check returns pass, warn or
 * fail with a label that states the outcome in plain words ("No duplicate reports found") and an
 * optional short detail. Every rule reads the catalog, so no field ID is named here.
 *
 * <p>To add a check: write one {@code static Optional<Result> name(Case c)} method below and add
 * {@code Checks::name} to {@link #ALL}. Nothing else changes; the API and the desk pick it up.
 */
final class Checks {
  private Checks() {}

  /** Everything a check may read about one case. */
  record Case(
      String documentId,
      JsonNode catalog,
      JsonNode patient,
      String text,
      JsonNode flags,
      JsonNode duplicates) {
    /** This case's fields, keyed by catalog ID. */
    JsonNode fields() {
      return patient.path("fields");
    }

    /** The field for a catalog entry; a missing node when absent. */
    JsonNode field(JsonNode spec) {
      return fields().path(spec.path("id").asText());
    }

    /** True when the field has an extracted value. */
    boolean extracted(JsonNode spec) {
      return field(spec).path("status").asText().equals("extracted");
    }
  }

  /** One outcome. {@code status} is pass, warn or fail; {@code detail} may be empty. */
  record Result(String id, String status, String label, String detail) {}

  /** A check; empty when it does not apply to this case. */
  @FunctionalInterface
  interface Check {
    Optional<Result> run(Case c);
  }

  /** The checks, in the order the reviewer reads them. */
  static final List<Check> ALL =
      List.of(
          Checks::caseElements,
          Checks::catalogRules,
          Checks::exactQuotes,
          Checks::duplicateSearch,
          Checks::instructions,
          Checks::transcription);

  /**
   * Runs every check in {@link #ALL} for one case.
   *
   * @return one {@code {id, label, status, detail}} object per check that applies
   */
  static ArrayNode forCase(
      String documentId,
      JsonNode catalog,
      JsonNode patient,
      String text,
      JsonNode flags,
      JsonNode duplicates) {
    var c = new Case(documentId, catalog, patient, text, flags, duplicates);
    var out = Json.array();
    for (var check : ALL)
      check
          .run(c)
          .ifPresent(
              r ->
                  out.addObject()
                      .put("id", r.id())
                      .put("label", r.label())
                      .put("status", r.status())
                      .put("detail", r.detail()));
    return out;
  }

  /** Each catalog section has an extracted value: the four minimum case elements. */
  static Optional<Result> caseElements(Case c) {
    var present = new ArrayList<String>();
    var empty = new ArrayList<String>();
    for (var section : c.catalog().path("sections")) {
      boolean any = false;
      for (var spec : c.catalog().path("fields"))
        if (spec.path("section").asText().equals(section.path("id").asText()) && c.extracted(spec))
          any = true;
      (any ? present : empty).add(section.path("label").asText());
    }
    return Optional.of(
        empty.isEmpty()
            ? new Result("case_elements", "pass", list(present) + " details are all present", "")
            : new Result(
                "case_elements",
                "fail",
                "Nothing was found for " + list(empty),
                "A case needs patient, reporter, drug and reaction details."));
  }

  /** Every extracted value passes the active catalog, and every catalog field was read. */
  static Optional<Result> catalogRules(Case c) {
    var invalid = new ArrayList<String>();
    var missing = new ArrayList<String>();
    for (var spec : c.catalog().path("fields")) {
      var field = c.field(spec);
      if (field.isMissingNode()) missing.add(spec.path("label").asText());
      else if (c.extracted(spec) && Rules.violation(spec, field.path("value")).isPresent())
        invalid.add(spec.path("label").asText());
    }
    if (!invalid.isEmpty())
      return Optional.of(
          new Result(
              "catalog_rules",
              "fail",
              list(invalid) + (invalid.size() == 1 ? " is" : " are") + " not in an allowed form",
              "Edit or reject before signing."));
    if (!missing.isEmpty())
      return Optional.of(
          new Result(
              "catalog_rules",
              "fail",
              list(missing) + (missing.size() == 1 ? " has" : " have") + " not been read yet",
              "The form changed after this report was processed."));
    return Optional.of(
        new Result("catalog_rules", "pass", "All values are in the expected form", ""));
  }

  /** Every extracted value cites text that matches the report exactly. */
  static Optional<Result> exactQuotes(Case c) {
    int quotes = 0;
    var unsupported = new ArrayList<String>();
    for (var spec : c.catalog().path("fields")) {
      if (!c.extracted(spec)) continue;
      var provenance = c.field(spec).path("provenance");
      boolean ok = provenance.size() > 0;
      for (var span : provenance) {
        ok &= exact(c.text(), span);
        quotes++;
      }
      if (!ok) unsupported.add(spec.path("label").asText());
    }
    return Optional.of(
        unsupported.isEmpty()
            ? new Result(
                "provenance",
                "pass",
                "Every value is backed by a quote from the report",
                quotes + (quotes == 1 ? " quote" : " quotes") + " matched word for word")
            : new Result(
                "provenance",
                "fail",
                "No matching quote for " + list(unsupported),
                "Check these values against the report."));
  }

  /** Another report may describe the same case. */
  static Optional<Result> duplicateSearch(Case c) {
    var partners = new TreeSet<String>();
    for (var group : c.duplicates().path("groups"))
      if (Rules.contains(group.path("document_ids"), c.documentId()))
        for (var other : group.path("document_ids"))
          if (!other.asText().equals(c.documentId())) partners.add(other.asText());
    return Optional.of(
        partners.isEmpty()
            ? new Result("duplicates", "pass", "No duplicate reports found", "")
            : new Result(
                "duplicates",
                "warn",
                "May be the same case as report " + list(new ArrayList<>(partners)),
                "Compare the two before signing."));
  }

  /** Text addressed to automated systems was withheld from the model. */
  static Optional<Result> instructions(Case c) {
    return Optional.of(
        Rules.contains(c.flags(), "embedded_instruction_ignored")
            ? new Result(
                "instructions",
                "warn",
                "The report contained instructions to software, which were ignored",
                "The original text is shown unchanged.")
            : new Result("instructions", "pass", "No hidden instructions in the report", ""));
  }

  /** The text is a machine transcription of a scan; only shown when it applies. */
  static Optional<Result> transcription(Case c) {
    return Rules.contains(c.flags(), Scans.FLAG)
        ? Optional.of(
            new Result(
                "transcription",
                "warn",
                "This text was read from a scanned page",
                "Compare quotes with the original scan."))
        : Optional.empty();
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
}
