package dev.caseintake;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

class DuplicateTest {
  private final JsonNode catalog =
      Json.parse(
          """
          {"fields":[{"id":"ref","section":"subject","type":"string","validation":{"pattern":"[A-Z]+"}},
           {"id":"years","section":"subject","type":"integer"},
           {"id":"exposure","section":"medication","type":"string"},
           {"id":"observations","section":"reaction","type":"string_list"}]}
          """);

  private JsonNode fields(String identity) {
    return Json.parse(
        """
        {"ref":{"status":"extracted","value":"%s"},"years":{"status":"extracted","value":31},
        "exposure":{"status":"extracted","value":"medicine"},
        "observations":{"status":"extracted","value":["symptom"]}}
        """
            .formatted(identity));
  }

  @Test
  void requiresIndependentIdentityExposureAndEventEvidence() {
    assertThat(Duplicates.reason(catalog, fields("AB"), fields("CD"))).isEmpty();
    assertThat(Duplicates.reason(catalog, fields("AB"), fields("AB"))).isPresent();
    var missing = fields("AB").deepCopy();
    ((com.fasterxml.jackson.databind.node.ObjectNode) missing).remove("observations");
    assertThat(Duplicates.reason(catalog, fields("AB"), missing)).isEmpty();
  }
}
