package dev.caseintake;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/**
 * The review desk's REST API under {@code /api}. It reads the catalog, reports, outputs and review
 * state from disk on every request, so a replay or a catalog edit shows on the next refresh.
 */
@RestController
@RequestMapping("/api")
public class ReviewApi {
  private final Path docs, outputs, definitions, reviews, fixtures;
  /** A "Subject:" or "Re:" line, used as the report title. */
  private static final Pattern HEADING = Pattern.compile("(?im)^(?:Subject|Re):\\s*(.+)$");

  /** For tests: folders given directly, with the default fixtures folder. */
  ReviewApi(Path docs, Path outputs, Path definitions, Path reviews) {
    this(docs, outputs, definitions, reviews, Path.of("fixtures"));
  }

  /** Folders come from the {@code intake.*} properties, with the repository layout as defaults. */
  @org.springframework.beans.factory.annotation.Autowired
  ReviewApi(
      @Value("${intake.docs:documents}") Path docs,
      @Value("${intake.out:out}") Path outputs,
      @Value("${intake.catalog:catalog/field_catalog.json}") Path definitions,
      @Value("${intake.reviews:review-state}") Path reviews,
      @Value("${intake.fixtures:fixtures}") Path fixtures) {
    this.docs = docs;
    this.outputs = outputs;
    this.definitions = definitions;
    this.reviews = reviews;
    this.fixtures = fixtures;
  }

  /** Report text, or the recorded transcript of a scanned report. */
  static Optional<Sources.SourceText> readable(Path source, Path fixtures, String id)
      throws IOException {
    var text = Sources.read(source);
    return text.isPresent() ? text : Scans.recorded(fixtures, id, source);
  }

  /** The original report file: the PDF for a scan, otherwise the UTF-8 text. 404 when unknown. */
  @GetMapping("/documents/{id}/original")
  org.springframework.http.ResponseEntity<byte[]> original(@PathVariable String id)
      throws IOException {
    Path file = source(id);
    var type =
        file.toString().endsWith(".pdf")
            ? org.springframework.http.MediaType.APPLICATION_PDF
            : new org.springframework.http.MediaType("text", "plain", StandardCharsets.UTF_8);
    return org.springframework.http.ResponseEntity.ok().contentType(type).body(Files.readAllBytes(file));
  }

  /** The active catalog after checking it; 500 with the problems when it is broken. */
  @GetMapping("/catalog")
  JsonNode catalog() throws IOException {
    try {
      return CatalogCheck.verified(Json.read(definitions));
    } catch (IllegalArgumentException invalid) {
      throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, invalid.getMessage());
    }
  }

  /** The duplicate index, or no groups when replay has not written one. */
  @GetMapping("/duplicates")
  JsonNode duplicates() throws IOException {
    Path file = outputs.resolve("duplicates.json");
    return Files.exists(file) ? Json.read(file) : Json.parse("{\"groups\":[]}");
  }

  /**
   * One summary per report that has an output: ID, title, number of cases, flags, decided fields
   * and signed cases.
   */
  @GetMapping("/documents")
  JsonNode documents() throws IOException {
    var list = Json.array();
    for (var source : Sources.discover(docs).entrySet()) {
      String id = source.getKey();
      if (!Files.exists(outputs.resolve(id + ".json"))) continue;
      var detail = detail(id, source.getValue());
      var cases = detail.at("/extraction/cases");
      var summary =
          list.addObject()
              .put("id", id)
              .put("title", detail.get("title").asText())
              .put("caseCount", cases.size())
              .put("reviewed", detail.path("reviews").size())
              .put("signed", detail.path("signoffs").size());
      summary.set("flags", detail.at("/extraction/flags"));
    }
    return list;
  }

  /** Everything the desk needs for one report. 404 when the report or its output is missing. */
  @GetMapping("/documents/{id}")
  JsonNode document(@PathVariable String id) throws IOException {
    return detail(id, source(id));
  }

  /** The report file for {@code id}; 404 unless both the report and its output exist. */
  private Path source(String id) throws IOException {
    Path source = Sources.discover(docs).get(id);
    if (source == null || !Files.isRegularFile(outputs.resolve(id + ".json")))
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Document not found");
    return source;
  }

  /**
   * Builds one report's detail: title, text (or scan transcript), the extraction, the revision,
   * this revision's decisions and sign-offs, the passage bounds, and the checks for each case. The
   * revision is the SHA-256 of text, extraction and catalog, so decisions never carry over to
   * changed values.
   */
  private ObjectNode detail(String id, Path source) throws IOException {
    boolean scanned = Sources.read(source).isEmpty();
    String text = readable(source, fixtures, id).map(Sources.SourceText::text).orElse("");
    var extraction = Json.read(outputs.resolve(id + ".json"));
    String fingerprint =
        Sources.digest(
            (text + "\n" + extraction + "\n" + catalog()).getBytes(StandardCharsets.UTF_8));
    var heading = HEADING.matcher(text);
    String title =
        heading.find()
            ? heading.group(1).strip()
            : text.lines().filter(l -> !l.isBlank()).findFirst().orElse("Scanned report");
    var detail =
        Json.object()
            .put("id", id)
            .put("title", title)
            .put("format", source.toString().endsWith(".pdf") ? "PDF" : "TXT")
            .put("text", text)
            .put("transcribed", scanned && !text.isEmpty())
            .put("revision", fingerprint);
    detail.set("extraction", extraction);
    Path file = reviews.resolve(fingerprint + ".json");
    detail.set("reviews", Files.exists(file) ? Json.read(file) : Json.object());
    // Passage boundaries, so the desk numbers evidence with the same IDs the assistant cites.
    var passages = detail.putArray("passages");
    for (var span : Evidence.index(text).passages())
      passages.addArray().add(span.start()).add(span.end());
    var catalog = catalog();
    var duplicates = duplicates();
    var checks = detail.putArray("checks");
    for (var c : extraction.path("cases"))
      checks.add(Checks.forCase(id, catalog, c, text, extraction.path("flags"), duplicates));
    Path signed = reviews.resolve(fingerprint + ".signoff.json");
    detail.set("signoffs", Files.exists(signed) ? Json.read(signed) : Json.object());
    return detail;
  }

  /**
   * Records that a named reviewer signed one case of the current revision. Every field of the case
   * needs a decision first, and a signed case cannot be signed again or have decisions changed.
   */
  @PostMapping("/documents/{id}/cases/{caseIndex}/sign")
  synchronized JsonNode sign(
      @PathVariable String id, @PathVariable int caseIndex, @RequestBody JsonNode body)
      throws IOException {
    var detail = detail(id, source(id));
    if (!detail.get("revision").asText().equals(body.path("revision").asText()))
      throw new ResponseStatusException(
          HttpStatus.CONFLICT, "Source or catalog changed; reload the document.");
    var c = detail.at("/extraction/cases").path(caseIndex);
    if (c.isMissingNode()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Unknown case");
    String reviewer = body.path("reviewer").isTextual() ? body.get("reviewer").asText().strip() : "";
    int length = reviewer.codePointCount(0, reviewer.length());
    if (length == 0 || length > 80)
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "Sign with a reviewer name of 1 to 80 characters.");
    var signoffs = (ObjectNode) detail.required("signoffs");
    String key = String.valueOf(caseIndex);
    if (signoffs.has(key))
      throw new ResponseStatusException(HttpStatus.CONFLICT, "This case is already signed.");
    var decisions = detail.required("reviews");
    int open = 0;
    for (var field : c.path("fields").properties())
      if (!decisions.has(caseIndex + "/" + field.getKey())) open++;
    if (open > 0)
      throw new ResponseStatusException(
          HttpStatus.CONFLICT,
          "Decide every field before signing: " + open + (open == 1 ? " field is" : " fields are")
              + " still open.");
    var checks = detail.at("/checks").path(caseIndex);
    int passed = 0;
    for (var check : checks) if (check.path("status").asText().equals("pass")) passed++;
    signoffs
        .putObject(key)
        .put("reviewer", reviewer)
        .put("signedAt", java.time.Instant.now().truncatedTo(java.time.temporal.ChronoUnit.SECONDS).toString())
        .put("checksPassed", passed)
        .put("checksTotal", checks.size());
    Json.write(reviews.resolve(detail.get("revision").asText() + ".signoff.json"), signoffs);
    return signoffs;
  }

  /**
   * Saves one reviewer decision: accepted, rejected, or edited with a value that must pass the
   * catalog. The request carries the revision and the decision the reviewer last saw; a stale
   * revision or a changed decision is refused with 409, and a signed case is locked.
   *
   * @return all decisions for this revision
   */
  @PatchMapping("/documents/{id}/cases/{caseIndex}/fields/{fieldId}")
  synchronized JsonNode review(
      @PathVariable String id,
      @PathVariable int caseIndex,
      @PathVariable String fieldId,
      @RequestBody JsonNode body)
      throws IOException {
    var detail = detail(id, source(id));
    if (!detail.get("revision").asText().equals(body.path("revision").asText()))
      throw new ResponseStatusException(
          HttpStatus.CONFLICT, "Source or catalog changed; reload the document.");
    var c = detail.at("/extraction/cases").path(caseIndex);
    if (!c.path("fields").has(fieldId))
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Unknown case or field");
    if (detail.path("signoffs").has(String.valueOf(caseIndex)))
      throw new ResponseStatusException(
          HttpStatus.CONFLICT, "This case is signed, so its decisions are locked.");
    String action = body.path("action").asText();
    if (!Set.of("accepted", "rejected", "edited").contains(action))
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported review action");
    var review = Json.object().put("action", action);
    if (action.equals("edited")) {
      var spec =
          java.util.stream.StreamSupport.stream(catalog().required("fields").spliterator(), false)
              .filter(f -> f.path("id").asText().equals(fieldId))
              .findFirst()
              .orElseThrow(
                  () ->
                      new ResponseStatusException(
                          HttpStatus.NOT_FOUND, "Field missing from catalog"));
      var value = body.path("value");
      Rules.violation(spec, value)
          .ifPresent(
              error -> {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, error);
              });
      review.set("value", value);
    }
    var state = (ObjectNode) detail.required("reviews");
    String key = caseIndex + "/" + fieldId;
    if (!Objects.equals(state.get(key), body.get("previous"))
        && !(state.get(key) == null && body.path("previous").isNull()))
      throw new ResponseStatusException(
          HttpStatus.CONFLICT, "Another reviewer changed this field; reload.");
    state.set(key, review);
    Json.write(reviews.resolve(detail.get("revision").asText() + ".json"), state);
    return state;
  }
}
