package dev.caseintake;

import static org.assertj.core.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.*;
import org.junit.jupiter.api.Test;

class ChecksTest {
  static final String TEXT = "📄 Age 54. Took aspirin.";
  final ObjectNode catalog =
      (ObjectNode)
          Json.parse(
              """
              {"catalog_version":"t","sections":[{"id":"p","label":"Patient"},{"id":"d","label":"Drug"}],
               "fields":[{"id":"age","label":"Age","section":"p","type":"integer","validation":{"max":120}},
                         {"id":"drug","label":"Drug name","section":"d","type":"string"}]}
              """);

  static JsonNode patient(String drug) {
    return Json.parse(
        """
        {"case_index":0,"fields":{
          "age":{"status":"extracted","value":54,"confidence":"high",
                 "provenance":[{"quote":"Age 54.","start":2,"end":9}]},
          "drug":%s}}
        """
            .formatted(drug));
  }

  static Map<String, JsonNode> byId(JsonNode checks) {
    var map = new LinkedHashMap<String, JsonNode>();
    checks.forEach(c -> map.put(c.path("id").asText(), c));
    return map;
  }

  @Test
  void allPassWhenEverySectionIsCitedExactly() {
    var checks =
        byId(
            Checks.forCase(
                "A",
                catalog,
                patient(
                    "{\"status\":\"extracted\",\"value\":\"aspirin\",\"confidence\":\"high\","
                        + "\"provenance\":[{\"quote\":\"Took aspirin.\",\"start\":10,\"end\":23}]}"),
                TEXT,
                Json.parse("[]"),
                Json.parse("{\"groups\":[]}")));
    // Additive: a new check may join Checks.ALL without breaking this test.
    var known = List.of("case_elements", "catalog_rules", "provenance", "duplicates", "instructions");
    assertThat(checks.keySet()).containsSubsequence(known).doesNotContain("transcription");
    known.forEach(id -> assertThat(checks.get(id).path("status").asText()).as(id).isEqualTo("pass"));
    assertThat(checks.get("provenance").path("detail").asText()).isEqualTo("2 quotes matched word for word");
    assertThat(checks.get("case_elements").path("label").asText())
        .isEqualTo("Patient and Drug details are all present");
    assertThat(checks.get("duplicates").path("label").asText()).isEqualTo("No duplicate reports found");
    assertThat(checks.get("instructions").path("label").asText())
        .isEqualTo("No hidden instructions in the report");
  }

  @Test
  void everyListedCheckHasAUniqueIdAStatusAndAPlainLabel() {
    var checks =
        Checks.forCase(
            "A",
            catalog,
            patient("{\"status\":\"unknown\"}"),
            TEXT,
            Json.parse("[\"machine_transcribed\"]"),
            Json.parse("{\"groups\":[]}"));
    assertThat(checks).hasSize(Checks.ALL.size());
    var ids = new HashSet<String>();
    checks.forEach(
        c -> {
          assertThat(ids.add(c.path("id").asText())).as("unique id").isTrue();
          assertThat(c.path("status").asText()).isIn("pass", "warn", "fail");
          assertThat(c.path("label").asText()).isNotBlank();
        });
  }

  @Test
  void namesEachProblemInPlainLanguage() {
    ((ObjectNode) catalog.at("/fields/0/validation")).put("max", 50);
    var checks =
        byId(
            Checks.forCase(
                "A",
                catalog,
                patient("{\"status\":\"unknown\"}"),
                TEXT.replace("54", "45"),
                Json.parse("[\"embedded_instruction_ignored\",\"machine_transcribed\"]"),
                Json.parse("{\"groups\":[{\"document_ids\":[\"A\",\"B\"]}]}")));
    assertThat(checks.get("case_elements").path("label").asText()).isEqualTo("Nothing was found for Drug");
    assertThat(checks.get("catalog_rules").path("label").asText()).isEqualTo("Age is not in an allowed form");
    assertThat(checks.get("provenance").path("status").asText()).isEqualTo("fail");
    assertThat(checks.get("duplicates").path("label").asText()).isEqualTo("May be the same case as report B");
    assertThat(checks.get("instructions").path("status").asText()).isEqualTo("warn");
    assertThat(checks.get("transcription").path("status").asText()).isEqualTo("warn");
  }
}
