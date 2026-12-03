package dev.caseintake;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.regex.Pattern;

/**
 * Normalize an attested dotted abbreviation once, under the definitions originally sent to the
 * model.
 */
final class Canonicalization {
  private static final Pattern DOTTED = Pattern.compile("(?:\\p{L}\\.)+\\p{L}\\.?");

  /**
   * Rewrites a dotted abbreviation such as "M.K." as "MK" when the catalog pattern accepts only the
   * compact form and a cited passage contains the dotted form. Changes {@code reply} in place.
   *
   * @param originalFields the catalog fields that were sent to the model in the recording
   */
  static void apply(JsonNode reply, JsonNode originalFields, Evidence source) {
    for (var c : reply.path("cases")) {
      for (var spec : originalFields) {
        if (!"string".equals(spec.path("type").asText()) || !spec.path("validation").has("pattern"))
          continue;
        var entry = c.path("fields").path(spec.path("id").asText());
        if (!(entry instanceof ObjectNode field) || !field.path("value").isTextual()) continue;
        String raw = field.get("value").asText();
        if (!DOTTED.matcher(raw).matches() || Rules.violation(spec, field.get("value")).isEmpty())
          continue;
        var canonical = Json.MAPPER.getNodeFactory().textNode(raw.replace(".", ""));
        if (Rules.violation(spec, canonical).isPresent()) continue;
        for (var ref : field.path("quotes")) {
          if (source.resolve(ref).map(s -> s.quote().contains(raw)).orElse(false)) {
            field.set("value", canonical);
            field.put("note", "Removed full stops from the source abbreviation " + raw);
            break;
          }
        }
      }
    }
  }
}
