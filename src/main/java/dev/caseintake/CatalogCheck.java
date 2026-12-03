package dev.caseintake;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.*;
import java.util.regex.*;

/**
 * Rejects a catalog that the pipeline or the review desk would otherwise handle silently. Every
 * problem names the field, so a live catalog edit fails at the point of the mistake.
 */
final class CatalogCheck {
  /** The seven field types the pipeline and the desk support. */
  static final Set<String> TYPES =
      Set.of("string", "integer", "number", "date", "coded", "coded_multi", "string_list");
  /** Each validation key and the field types it may be used with. */
  private static final Map<String, Set<String>> RULES_BY_TYPE =
      Map.of(
          "pattern", Set.of("string"),
          "min", Set.of("integer", "number"),
          "max", Set.of("integer", "number"));
  private static final Pattern ID = Pattern.compile("[A-Za-z0-9_-]+");

  private CatalogCheck() {}

  /**
   * Returns the catalog unchanged when it is valid.
   *
   * @throws IllegalArgumentException listing every problem, each naming its field
   */
  static JsonNode verified(JsonNode catalog) {
    var problems = problems(catalog);
    if (!problems.isEmpty())
      throw new IllegalArgumentException("Catalog is invalid: " + String.join(" ", problems));
    return catalog;
  }

  /** Every structural problem in the catalog, in plain words; empty when it is valid. */
  static List<String> problems(JsonNode catalog) {
    var problems = new ArrayList<String>();
    if (catalog.path("catalog_version").asText().isBlank())
      problems.add("catalog_version is required.");
    var sections = new HashSet<String>();
    if (!catalog.path("sections").isArray() || catalog.path("sections").isEmpty())
      problems.add("sections must list at least one section.");
    for (var section : catalog.path("sections")) {
      String id = section.path("id").asText();
      if (id.isBlank() || section.path("label").asText().isBlank())
        problems.add("Every section needs an id and a label.");
      else if (!sections.add(id)) problems.add("Section '" + id + "' is listed twice.");
    }
    if (!catalog.path("fields").isArray()) {
      problems.add("fields must be an array.");
      return problems;
    }
    var ids = new HashSet<String>();
    for (var field : catalog.path("fields")) {
      String id = field.path("id").asText();
      String name = "Field '" + id + "'";
      if (!ID.matcher(id).matches()) {
        problems.add("Field ids use letters, digits, underscores or hyphens; found '" + id + "'.");
        continue;
      }
      if (!ids.add(id)) problems.add(name + " is defined twice.");
      if (field.path("label").asText().isBlank()) problems.add(name + " needs a label.");
      String section = field.path("section").asText();
      if (!sections.contains(section))
        problems.add(
            name + " names section '" + section + "', which is not listed in sections.");
      String type = field.path("type").asText();
      if (!TYPES.contains(type)) {
        problems.add(name + " has type '" + type + "'. Use one of " + new TreeSet<>(TYPES) + ".");
        continue;
      }
      boolean coded = type.equals("coded") || type.equals("coded_multi");
      if (coded) options(field, name, problems);
      else if (field.has("options"))
        problems.add(name + " has options, which apply only to coded and coded_multi fields.");
      rules(field, type, name, problems);
    }
    return problems;
  }

  /** Coded fields need at least one option, each with a unique code and a label. */
  private static void options(JsonNode field, String name, List<String> problems) {
    var options = field.path("options");
    if (!options.isArray() || options.isEmpty()) {
      problems.add(name + " needs at least one option.");
      return;
    }
    var codes = new HashSet<String>();
    for (var option : options) {
      String code = option.path("code").asText();
      if (!option.path("code").isTextual() || code.isBlank() || option.path("label").asText().isBlank())
        problems.add(name + " has an option without a code and a label.");
      else if (!codes.add(code)) problems.add(name + " repeats option code '" + code + "'.");
    }
  }

  /**
   * Validation may use only {@code pattern} on strings and {@code min} or {@code max} on numbers,
   * with values that make sense.
   */
  private static void rules(JsonNode field, String type, String name, List<String> problems) {
    if (!field.has("validation")) return;
    var validation = field.path("validation");
    if (!validation.isObject()) {
      problems.add(name + " validation must be an object.");
      return;
    }
    for (var key : validation.properties()) {
      var types = RULES_BY_TYPE.get(key.getKey());
      if (types == null)
        problems.add(name + " uses unknown validation key '" + key.getKey() + "'.");
      else if (!types.contains(type))
        problems.add(name + " cannot use '" + key.getKey() + "' with type " + type + ".");
    }
    if (validation.has("pattern")) {
      try {
        Pattern.compile(validation.path("pattern").asText());
      } catch (PatternSyntaxException invalid) {
        problems.add(name + " has a pattern that does not compile.");
      }
    }
    for (String bound : List.of("min", "max"))
      if (validation.has(bound) && !validation.get(bound).isNumber())
        problems.add(name + " " + bound + " must be a number.");
    if (validation.path("min").isNumber()
        && validation.path("max").isNumber()
        && validation.get("min").decimalValue().compareTo(validation.get("max").decimalValue()) > 0)
      problems.add(name + " has min greater than max.");
  }
}
