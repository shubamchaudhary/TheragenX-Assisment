package dev.caseintake;

import com.fasterxml.jackson.databind.JsonNode;
import java.io.IOException;
import java.nio.file.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/** Questions about one report, answered from its passages with resolved citations. */
@RestController
@RequestMapping("/api")
public class AssistantApi {
  private final Path docs, outputs, definitions, fixtures;
  private final Assistant assistant;

  @Autowired
  AssistantApi(
      @Value("${intake.docs:documents}") Path docs,
      @Value("${intake.out:out}") Path outputs,
      @Value("${intake.catalog:catalog/field_catalog.json}") Path definitions,
      @Value("${intake.assistant:fixtures/assistant}") Path recordings,
      @Value("${intake.fixtures:fixtures}") Path fixtures) {
    this(
        docs,
        outputs,
        definitions,
        new Assistant(recordings, Assistant.liveFromEnvironment()),
        fixtures);
  }

  AssistantApi(Path docs, Path outputs, Path definitions, Assistant assistant) {
    this(docs, outputs, definitions, assistant, Path.of("fixtures"));
  }

  AssistantApi(Path docs, Path outputs, Path definitions, Assistant assistant, Path fixtures) {
    this.fixtures = fixtures;
    this.docs = docs;
    this.outputs = outputs;
    this.definitions = definitions;
    this.assistant = assistant;
  }

  @GetMapping("/assistant")
  JsonNode status() {
    return assistant.status();
  }

  @PostMapping("/documents/{id}/ask")
  JsonNode ask(@PathVariable String id, @RequestBody JsonNode body) throws Exception {
    String question = body.path("question").isTextual() ? body.get("question").asText().strip() : "";
    int length = question.codePointCount(0, question.length());
    if (length == 0 || length > Assistant.MAX_QUESTION)
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST,
          "Ask a question of 1 to " + Assistant.MAX_QUESTION + " characters.");
    Path path = Sources.discover(docs).get(id);
    Path output = outputs.resolve(id + ".json");
    if (path == null || !Files.isRegularFile(output))
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Document not found");
    var source =
        ReviewApi.readable(path, fixtures, id)
            .orElseThrow(
                () ->
                    new ResponseStatusException(
                        HttpStatus.BAD_REQUEST, "This report has no text to ask about."));
    JsonNode catalog;
    try {
      catalog = CatalogCheck.verified(Json.read(definitions));
    } catch (IllegalArgumentException invalid) {
      throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, invalid.getMessage());
    }
    var extraction = Json.read(output);
    Integer caseIndex = null;
    if (body.hasNonNull("caseIndex")) {
      if (!body.get("caseIndex").canConvertToExactIntegral()
          || !extraction.path("cases").has(body.get("caseIndex").asInt()))
        throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Unknown case");
      caseIndex = body.get("caseIndex").asInt();
    }
    String fieldId = body.hasNonNull("fieldId") ? body.get("fieldId").asText() : null;
    if (fieldId != null) {
      boolean known = false;
      for (var spec : catalog.required("fields")) known |= spec.path("id").asText().equals(fieldId);
      if (caseIndex == null || !known)
        throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Unknown case or field");
    }
    try {
      return assistant.ask(id, source, catalog, extraction, caseIndex, fieldId, question);
    } catch (Assistant.Unavailable offline) {
      throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, offline.getMessage());
    } catch (IOException | IllegalArgumentException failed) {
      throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, failed.getMessage());
    }
  }
}
