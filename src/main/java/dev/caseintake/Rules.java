package dev.caseintake;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.*;
import java.util.*;
import java.util.stream.StreamSupport;

/**
 * The seven catalog types and the {@code pattern}, {@code min} and {@code max} rules, shared by
 * model values, reviewer edits and the Check step.
 */
final class Rules {
  private Rules() {}

  /**
   * Checks a value against its catalog field.
   *
   * @param spec the field's catalog entry: type, options and validation
   * @param value the proposed value
   * @return empty when valid; otherwise why it fails (type or options, pattern, or range)
   */
  static Optional<String> violation(JsonNode spec, JsonNode value) {
    String type = spec.path("type").asText();
    boolean valid =
        switch (type) {
          case "string" -> value.isTextual() && !value.asText().isBlank();
          case "integer" -> value.isIntegralNumber();
          case "number" -> value.isNumber() && Double.isFinite(value.doubleValue());
          case "date" -> isDate(value);
          case "coded" -> allowed(spec, value);
          case "coded_multi", "string_list" ->
              arrayMatches(spec, value, type.equals("coded_multi"));
          default -> throw new IllegalArgumentException("Unrecognized catalog type " + type);
        };
    if (!valid) return Optional.of("Value fails catalog type or options (" + type + ").");
    var rule = spec.path("validation");
    if (rule.has("pattern") && !value.asText().matches(rule.get("pattern").asText()))
      return Optional.of("Value fails the catalog pattern.");
    if (value.isNumber()
        && ((rule.has("min") && value.decimalValue().compareTo(rule.get("min").decimalValue()) < 0)
            || (rule.has("max")
                && value.decimalValue().compareTo(rule.get("max").decimalValue()) > 0)))
      return Optional.of("Value is outside the catalog range.");
    return Optional.empty();
  }

  /** A {@code YYYY-MM-DD} string that is a real calendar date. */
  private static boolean isDate(JsonNode value) {
    if (!value.isTextual() || !value.asText().matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")) return false;
    try {
      LocalDate.parse(value.asText());
      return true;
    } catch (DateTimeException invalid) {
      return false;
    }
  }

  /** True when a JSON array holds an element whose text equals {@code text}. */
  static boolean contains(JsonNode array, String text) {
    return StreamSupport.stream(array.spliterator(), false).anyMatch(n -> n.asText().equals(text));
  }

  /** True when {@code value} is one of the field's option codes. */
  private static boolean allowed(JsonNode spec, JsonNode value) {
    return value.isTextual()
        && StreamSupport.stream(spec.path("options").spliterator(), false)
            .anyMatch(o -> o.path("code").equals(value));
  }

  /**
   * A list of unique, non-blank strings; for a coded list, also non-empty with every item an option
   * code.
   */
  private static boolean arrayMatches(JsonNode spec, JsonNode value, boolean coded) {
    if (!value.isArray() || (coded && value.isEmpty())) return false;
    var unique = new HashSet<String>();
    for (var item : value) {
      if (!item.isTextual()
          || item.asText().isBlank()
          || !unique.add(item.asText())
          || (coded && !allowed(spec, item))) return false;
    }
    return true;
  }
}
