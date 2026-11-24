package dev.caseintake;

import static org.assertj.core.api.Assertions.*;

import java.nio.file.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class ReplayTest {
  @TempDir Path temp;

  @Test
  void replaysChangedCatalogAndNewDocumentThroughNormalEntryPoint() throws Exception {
    var docs = Files.createDirectory(temp.resolve("documents"));
    var fixtures = Files.createDirectory(temp.resolve("fixtures"));
    var out = temp.resolve("out");
    var catalog = temp.resolve("catalog.json");
    var source = docs.resolve("UNSEEN.txt");
    Files.writeString(source, "📃 Amount was 8.\nThis was confirmed.");
    var request = Prompt.request("demo", Json.parse("{\"fields\":[]}"), Files.readString(source));
    var raw =
        Json.parse(
            """
            {"flags":[],"cases":[{"label":"Example","fields":{"sample":{"value":8,"confidence":"high","quotes":[1]}}}]}
            """);
    var envelope = Json.object();
    envelope.putArray("choices").addObject().putObject("message").put("content", raw.toString());
    var record =
        Json.object()
            .put("source_sha256", Sources.digest(Files.readAllBytes(source)))
            .put("provider", "test");
    record.set("request", request);
    record.putArray("attempts").addObject().put("status", 200).set("body", envelope);
    Json.write(fixtures.resolve("UNSEEN.json"), record);
    var cat =
        Json.parse(
            """
            {"catalog_version":"v1","confidence_levels":["high","medium","low"],
             "sections":[{"id":"s","label":"Sample"}],
             "fields":[{"id":"sample","label":"Sample","section":"s","type":"integer"}]}
            """);
    Json.write(catalog, cat);
    String[] args = {
      "--mode=replay",
      "--docs=" + docs,
      "--fixtures=" + fixtures,
      "--out=" + out,
      "--catalog=" + catalog
    };
    Intake.main(args);
    var baseline = Json.read(out.resolve("UNSEEN.json"));
    assertThat(baseline.at("/cases/0/fields/sample/value").intValue()).isEqualTo(8);
    assertThat(baseline.at("/cases/0/fields/sample/provenance/0/quote").asText())
        .isEqualTo("📃 Amount was 8.");
    ((com.fasterxml.jackson.databind.node.ObjectNode) cat.at("/fields/0"))
        .putObject("validation")
        .put("max", 7);
    ((com.fasterxml.jackson.databind.node.ArrayNode) cat.get("fields"))
        .addObject()
        .put("id", "additional")
        .put("label", "Additional")
        .put("section", "s")
        .put("type", "date");
    Json.write(catalog, cat);
    Intake.main(args);
    var changed = Json.read(out.resolve("UNSEEN.json")).at("/cases/0/fields");
    assertThat(changed.at("/sample/note").asText()).contains("range");
    assertThat(changed.at("/additional/note").asText()).contains("record");
  }
}
