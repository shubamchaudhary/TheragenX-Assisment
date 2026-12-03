package dev.caseintake;

import java.nio.file.Path;

/**
 * One extraction run over a folder of reports. It holds no rules of its own: it calls the steps in
 * order for each report, then writes the duplicate index.
 *
 * @param documents folder of TXT and PDF reports, searched recursively
 * @param catalogFile the field catalog
 * @param fixtures folder of recorded model exchanges, written in live mode and read in replay
 * @param output folder for {@code <id>.json} and {@code duplicates.json}
 */
record Pipeline(Path documents, Path catalogFile, Path fixtures, Path output) {
  /**
   * Processes each report: read the text (or transcribe a scan), ask the model or replay its
   * recording, repair a malformed case, validate against the catalog and write the output. A report
   * with no readable text gets an {@code unsupported_format} output with no cases.
   *
   * @param mode "live" or "replay", printed as progress
   * @param provider the model adapter: {@link HttpModel} or {@link Recording}
   * @param only one document ID to process, or empty for all
   * @throws IllegalArgumentException when the catalog is invalid, there are no reports, or
   *     {@code only} names an unknown report
   */
  void run(String mode, LanguageModel provider, String only) throws Exception {
    var catalog = CatalogCheck.verified(Json.read(catalogFile));
    var sources = Sources.discover(documents);
    if (sources.isEmpty())
      throw new IllegalArgumentException("No TXT or PDF reports in the documents directory.");
    if (!only.isEmpty() && !sources.containsKey(only))
      throw new IllegalArgumentException("Unknown document " + only);
    for (var source : sources.entrySet()) {
      String id = source.getKey();
      if (!only.isEmpty() && !id.equals(only)) continue;
      var path = source.getValue();
      System.out.println(mode + " " + id);
      var dest = output.resolve(id + ".json");
      var sourceText = Sources.read(path);
      boolean transcribed = false;
      if (sourceText.isEmpty() && path.toString().endsWith(".pdf")) {
        sourceText = Scans.transcribe(provider, fixtures, id, path);
        transcribed = sourceText.isPresent();
      }
      if (sourceText.isEmpty()) {
        var out =
            Json.object()
                .put("document_id", id)
                .put("catalog_version", catalog.required("catalog_version").asText());
        out.putArray("flags").add("unsupported_format");
        out.putArray("cases");
        Json.write(dest, out);
        continue;
      }
      var input = sourceText.get();
      var text = input.text();
      var fixture = fixtures.resolve(id + ".json");
      var prediction = provider.predict(fixture, input.digest(), catalog, text);
      CaseRepair.apply(
          provider, prediction.reply(), fixture.getParent(), id, input.digest(), catalog, text);
      var result = Extraction.build(id, text, catalog, prediction.model(), prediction.reply());
      if (transcribed) result.withArrayProperty("flags").add(Scans.FLAG);
      Json.write(dest, result);
    }
    Json.write(
        output.resolve("duplicates.json"), Duplicates.find(output, sources.keySet(), catalog));
  }
}
