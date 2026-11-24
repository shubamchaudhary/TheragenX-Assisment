package dev.caseintake;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

class CanonicalizationTest {
  private final JsonNode original =
      Json.parse(
          """
          [{"id":"reference","type":"string","validation":{"pattern":"^[A-Z]+$"}}]
          """);

  private JsonNode raw() {
    return Json.parse(
        """
        {"flags":[],"cases":[{"fields":{"reference":{"value":"A.B.","confidence":"high","quotes":[1]}}}]}
        """);
  }

  @Test
  void normalizesOnlyIfCitedAndOriginalPatternAcceptsTheResult() {
    var field = raw();
    Canonicalization.apply(field, original, Evidence.index("Reference A.B."));
    assertThat(field.at("/cases/0/fields/reference/value").asText()).isEqualTo("AB");
    var other = raw();
    Canonicalization.apply(other, original, Evidence.index("Unrelated source."));
    assertThat(other.at("/cases/0/fields/reference/value").asText()).isEqualTo("A.B.");
  }

  @Test
  void normalizedValueStillHasToPassChangedCatalog() {
    var field = raw();
    Canonicalization.apply(field, original, Evidence.index("Reference A.B."));
    var changed =
        Json.parse(
            """
            {"catalog_version":"v2","confidence_levels":["high"],"fields":[
            {"id":"reference","type":"string","validation":{"pattern":"^[A-Z]{3}$"}}]}
            """);
    assertThat(
            Extraction.build("demo", "Reference A.B.", changed, "test", field)
                .at("/cases/0/fields/reference/status")
                .asText())
        .isEqualTo("unknown");
  }
}
