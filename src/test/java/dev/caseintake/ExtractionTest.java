package dev.caseintake;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

class ExtractionTest {
  private final JsonNode catalog =
      Json.parse(
          """
          {"catalog_version":"demo","confidence_levels":["low","medium","high"],"fields":[
            {"id":"amount","type":"integer","validation":{"min":0,"max":10}},
            {"id":"when","type":"date"},{"id":"new_field","type":"string"}]}
          """);

  private JsonNode fields(String values) {
    var reply =
        Json.parse("{\"flags\":[],\"cases\":[{\"label\":\"Example\",\"fields\":" + values + "}]}");
    return Extraction.build("sample", "📄 dose 8 on Tuesday", catalog, "test/model", reply)
        .at("/cases/0/fields");
  }

  @Test
  void anchorsUnicodeCodePointsAndFillsNewFields() {
    var result =
        fields(
            """
            {"amount":{"value":8,"confidence":"high","quotes":["dose 8"]}}
            """);
    assertThat(result.at("/amount/provenance/0/start").intValue()).isEqualTo(2);
    assertThat(result.at("/amount/provenance/0/end").intValue()).isEqualTo(8);
    assertThat(result.at("/new_field/status").asText()).isEqualTo("unknown");
    assertThat(result.at("/new_field/note").asText()).contains("record");
  }

  @Test
  void changedRangeAndInvalidDateBecomeUnknown() {
    var result =
        fields(
            """
            {"amount":{"value":11,"confidence":"high","quotes":["dose 8"]},
             "when":{"value":"2026-02-30","confidence":"low","quotes":["Tuesday"]}}
            """);
    assertThat(result.at("/amount/status").asText()).isEqualTo("unknown");
    assertThat(result.at("/when/status").asText()).isEqualTo("unknown");
  }

  @Test
  void ungroundedValuesCannotSurviveReplay() {
    var result =
        fields(
            """
            {"amount":{"value":7,"confidence":"medium","quotes":["dose 7"]}}
            """);
    assertThat(result.at("/amount/status").asText()).isEqualTo("unknown");
  }

  @Test
  void explicitSourceConflictKeepsAlternativesAndEvidenceWithoutChoosingAValue() {
    var reply =
        Json.parse(
            """
            {"cases":[{"fields":{"amount":{"status":"conflict","note":"8 versus 9","quotes":[1,2]}}}],"flags":[]}
            """);
    var result =
        Extraction.build("sample", "Measured 8.\nRecorded 9.", catalog, "test/model", reply)
            .at("/cases/0/fields/amount");
    assertThat(result.path("status").asText()).isEqualTo("conflict");
    assertThat(result.get("provenance")).hasSize(2);
    assertThat(result.has("value")).isFalse();
    assertThat(result.has("confidence")).isFalse();
  }
}
