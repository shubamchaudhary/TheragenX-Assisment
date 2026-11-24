package dev.caseintake;

import static org.assertj.core.api.Assertions.assertThat;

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
}
