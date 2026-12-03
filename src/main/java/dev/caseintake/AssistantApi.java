package dev.caseintake;

import com.fasterxml.jackson.databind.JsonNode;
import java.io.IOException;
import java.nio.file.*;
import java.time.Duration;
import java.util.*;
import java.util.function.Consumer;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/** Questions about one report, answered from its passages with resolved citations. */
@RestController
@RequestMapping("/api")
public class AssistantApi {
  private final Path docs, outputs, definitions, fixtures;
  private final Assistant assistant;

  /**
   * Folders come from the {@code intake.*} properties; answers are live only when
   * {@code MODEL_ENDPOINT} is set.
   */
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
        new Assistant(recordings, Assistant.liveFromEnvironment(), 12),
        fixtures);
  }

  /** For tests: a given assistant and the default fixtures folder. */
  AssistantApi(Path docs, Path outputs, Path definitions, Assistant assistant) {
    this(docs, outputs, definitions, assistant, Path.of("fixtures"));
  }

  /** For tests: a given assistant and folders. */
  AssistantApi(Path docs, Path outputs, Path definitions, Assistant assistant, Path fixtures) {
    this.fixtures = fixtures;
    this.docs = docs;
    this.outputs = outputs;
    this.definitions = definitions;
    this.assistant = assistant;
  }

  /** Whether new questions are answered live, and by which model. */
  @GetMapping("/assistant")
  JsonNode status() {
    return assistant.status();
  }

  /** A validated question, ready to send. */
  private record Question(
      String id,
      Sources.SourceText source,
      JsonNode catalog,
      JsonNode extraction,
      Integer caseIndex,
      String fieldId,
      String text,
      List<Assistant.Turn> history) {}

  /** The whole answer at once. */
  @PostMapping("/documents/{id}/ask")
  JsonNode ask(@PathVariable String id, @RequestBody JsonNode body) throws Exception {
    var q = question(id, body);
    try {
      return run(q, text -> {});
    } catch (Assistant.Unavailable offline) {
      throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, offline.getMessage());
    } catch (IOException | IllegalArgumentException failed) {
      throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, failed.getMessage());
    }
  }

  /**
   * The answer as server-sent events: "delta" events carry text as it is written, then one "done"
   * event carries the resolved answer, or one "error" event carries a status and message. Request
   * problems are ordinary HTTP errors before the stream starts.
   */
  @PostMapping(value = "/documents/{id}/ask/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
  SseEmitter stream(@PathVariable String id, @RequestBody JsonNode body) throws Exception {
    var q = question(id, body);
    var emitter = new SseEmitter(Duration.ofMinutes(3).toMillis());
    var open = new boolean[] {true};
    Consumer<Object[]> send =
        event -> {
          if (!open[0]) return;
          try {
            emitter.send(
                SseEmitter.event()
                    .name((String) event[0])
                    .data(event[1], MediaType.APPLICATION_JSON));
          } catch (IOException | IllegalStateException gone) {
            open[0] = false; // The reviewer left; the model call still finishes and is recorded.
          }
        };
    Thread.ofVirtual()
        .start(
            () -> {
              try {
                var result =
                    run(q, text -> send.accept(new Object[] {"delta", Json.object().put("text", text)}));
                send.accept(new Object[] {"done", result});
              } catch (Assistant.Unavailable offline) {
                send.accept(new Object[] {"error", failure(503, offline.getMessage())});
              } catch (Exception failed) {
                send.accept(new Object[] {"error", failure(502, failed.getMessage())});
              } finally {
                emitter.complete();
              }
            });
    return emitter;
  }

  /** The data of an {@code error} event: an HTTP-style status and a message. */
  private static JsonNode failure(int status, String message) {
    return Json.object().put("status", status).put("message", Objects.toString(message, "Failed"));
  }

  /**
   * Asks the assistant, passing visible text to {@code onText} as it streams; returns the final
   * answer.
   */
  private JsonNode run(Question q, Consumer<String> onText) throws Exception {
    return assistant.ask(
        q.id(),
        q.source(),
        q.catalog(),
        q.extraction(),
        q.caseIndex(),
        q.fieldId(),
        q.text(),
        q.history(),
        onText);
  }

  /**
   * Validates a request before any answer starts: question length, a known report with text, a
   * valid catalog, an existing case and catalog field, and at most three earlier turns.
   *
   * @throws ResponseStatusException 400, 404 or 500 naming the problem
   */
  private Question question(String id, JsonNode body) throws IOException {
    String question = text(body.path("question"), Assistant.MAX_QUESTION, "Ask a question");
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
    var history = new ArrayList<Assistant.Turn>();
    var turns = body.path("history");
    if (!turns.isMissingNode() && !turns.isNull()) {
      if (!turns.isArray() || turns.size() > Assistant.MAX_TURNS)
        throw new ResponseStatusException(
            HttpStatus.BAD_REQUEST,
            "history holds at most " + Assistant.MAX_TURNS + " earlier turns.");
      for (var turn : turns)
        history.add(
            new Assistant.Turn(
                text(turn.path("question"), Assistant.MAX_QUESTION, "Each earlier question"),
                text(turn.path("answer"), Assistant.MAX_TURN_TEXT, "Each earlier answer")));
    }
    return new Question(id, source, catalog, extraction, caseIndex, fieldId, question, history);
  }

  /** Trimmed text of 1 to {@code max} code points, or HTTP 400 naming {@code what}. */
  private static String text(JsonNode node, int max, String what) {
    String value = node.isTextual() ? node.asText().strip() : "";
    int length = value.codePointCount(0, value.length());
    if (length == 0 || length > max)
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, what + " must have 1 to " + max + " characters.");
    return value;
  }
}
