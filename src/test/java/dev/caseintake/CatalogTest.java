package dev.caseintake;

import static org.assertj.core.api.Assertions.*;

import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class CatalogTest {
  @ParameterizedTest
  @CsvSource(
      delimiter = '|',
      value = {
        "integer|1|true",
        "integer|1.5|false",
        "integer|\"2\"|false",
        "number|0.25|true",
        "number|-1|false",
        "number|121|false",
        "string|\"AB\"|true",
        "string|\"a b\"|false",
        "date|\"2024-02-29\"|true",
        "date|\"2026-02-29\"|false",
        "coded|\"x\"|true",
        "coded|\"y\"|false",
        "coded_multi|[\"x\"]|true",
        "coded_multi|[\"z\"]|false",
        "coded_multi|[]|false",
        "string_list|[]|true",
        "string_list|[\"x\",\"x\"]|false",
        "string_list|[\" \"]|false"
      })
  void validatesCatalogTypes(String type, String json, boolean valid) {
    var entry = Json.object().put("type", type);
    entry.putArray("options").addObject().put("code", "x");
    if (type.equals("string")) entry.putObject("validation").put("pattern", "^[A-Z]+$");
    else entry.putObject("validation").put("min", 0).put("max", 120);
    assertThat(Rules.violation(entry, Json.parse(json)).isEmpty()).isEqualTo(valid);
  }

  private static final String VALID =
      """
      {"catalog_version":"t","sections":[{"id":"report","label":"Report"}],"fields":[
        {"id":"contact","label":"Contact","section":"report","type":"coded",
         "options":[{"code":"email","label":"Email"}]},
        {"id":"age","label":"Age","section":"report","type":"integer",
         "validation":{"min":0,"max":120}}]}
      """;

  @Test
  void committedCatalogPassesTheContract() throws Exception {
    assertThat(CatalogCheck.problems(Json.read(Path.of("catalog/field_catalog.json")))).isEmpty();
    assertThat(CatalogCheck.problems(Json.parse(VALID))).isEmpty();
  }

  @ParameterizedTest
  @CsvSource(
      delimiter = '|',
      value = {
        "/fields/0/section|\"elsewhere\"|names section 'elsewhere'",
        "/fields/0/type|\"choice\"|has type 'choice'",
        "/fields/0/label|\"\"|needs a label",
        "/fields/0/options|[]|needs at least one option",
        "/fields/0/options/0/code|\"\"|without a code",
        "/fields/1/id|\"contact\"|defined twice",
        "/fields/1/id|\"a/b\"|Field ids use",
        "/fields/1/options|[{\"code\":\"x\",\"label\":\"X\"}]|apply only to coded",
        "/fields/1/validation/pattern|\"^[0-9]+$\"|cannot use 'pattern'",
        "/fields/1/validation/step|1|unknown validation key 'step'",
        "/fields/1/validation/min|200|min greater than max",
        "/fields/1/validation/max|\"ten\"|max must be a number",
        "/catalog_version|\"\"|catalog_version is required"
      })
  void rejectsCatalogEditsThatWouldOtherwiseBeSilent(String path, String json, String message) {
    var catalog = (com.fasterxml.jackson.databind.node.ObjectNode) Json.parse(VALID);
    int slash = path.lastIndexOf('/');
    var parent = catalog.at(path.substring(0, slash));
    var value = Json.parse(json);
    if (parent instanceof com.fasterxml.jackson.databind.node.ObjectNode object)
      object.set(path.substring(slash + 1), value);
    else ((com.fasterxml.jackson.databind.node.ArrayNode) parent)
        .set(Integer.parseInt(path.substring(slash + 1)), value);
    assertThatThrownBy(() -> CatalogCheck.verified(catalog))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining(message);
  }
}
