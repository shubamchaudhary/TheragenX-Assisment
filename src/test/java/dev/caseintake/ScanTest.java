package dev.caseintake;

import static org.assertj.core.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.sun.net.httpserver.HttpServer;
import java.io.ByteArrayOutputStream;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class ScanTest {
  @TempDir Path temp;
  static final byte[] JPEG = {(byte) 0xff, (byte) 0xd8, 1, 2, '\n', (byte) 0xff, (byte) 0xd9};
  static final String TRANSCRIPT = "Patient AB, a 40-year-old man.\nHe developed a rash.";

  static byte[] scannedPdf() throws Exception {
    var pdf = new ByteArrayOutputStream();
    pdf.write(
        ("%PDF-1.3\n1 0 obj\n<< /Type /XObject /Subtype /Image /Width 2 /Height 2"
                + " /Filter /FlateDecode /Length 2 >>\nstream\nxx\nendstream\nendobj\n"
                + "2 0 obj\n<< /Type /XObject /Subtype /Image /Width 2 /Height 2"
                + " /Filter /DCTDecode /Length 7 >>\nstream\n")
            .getBytes(StandardCharsets.ISO_8859_1));
    pdf.write(JPEG);
    pdf.write("\nendstream\nendobj\n%%EOF\n".getBytes(StandardCharsets.ISO_8859_1));
    return pdf.toByteArray();
  }

  @Test
  void findsOnlyTheJpegPagesOfAnImageOnlyPdf() throws Exception {
    var pages = Scans.jpegPages(scannedPdf());
    assertThat(pages).hasSize(1);
    assertThat(pages.get(0)).isEqualTo(JPEG);
    assertThat(Scans.jpegPages("%PDF-1.3\nno images".getBytes(StandardCharsets.UTF_8))).isEmpty();
  }

  @Test
  void transcribesOnceThenExtractsReplaysAndServesTheTranscript() throws Exception {
    var docs = Files.createDirectory(temp.resolve("documents"));
    Files.write(docs.resolve("SCAN.pdf"), scannedPdf());
    var catalog = temp.resolve("catalog.json");
    Files.writeString(
        catalog,
        """
        {"catalog_version":"t","confidence_levels":["high","medium","low"],
         "sections":[{"id":"p","label":"Patient"}],
         "fields":[{"id":"age","label":"Age","section":"p","type":"integer"}]}
        """);
    var calls = new AtomicInteger();
    var stub = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    stub.createContext(
        "/",
        exchange -> {
          calls.incrementAndGet();
          String body = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
          String content =
              body.contains("data:image/jpeg;base64,")
                  ? Json.object().put("text", TRANSCRIPT).toString()
                  : "{\"flags\":[],\"cases\":[{\"label\":\"AB\",\"fields\":{\"age\":"
                      + "{\"value\":40,\"confidence\":\"high\",\"quotes\":[1]}}}]}";
          var envelope = Json.object();
          envelope.putArray("choices").addObject().putObject("message").put("content", content);
          byte[] bytes = envelope.toString().getBytes(StandardCharsets.UTF_8);
          exchange.sendResponseHeaders(200, bytes.length);
          exchange.getResponseBody().write(bytes);
          exchange.close();
        });
    stub.start();
    var live =
        new HttpModel(
            URI.create("http://127.0.0.1:" + stub.getAddress().getPort() + "/"),
            "stub",
            "vision",
            "",
            0,
            Duration.ofSeconds(10),
            900);
    var fixtures = temp.resolve("fixtures");
    try {
      new Pipeline(docs, catalog, fixtures, temp.resolve("live")).run("live", live, "");
    } finally {
      stub.stop(0);
    }
    assertThat(calls.get()).isEqualTo(2);
    var output = Json.read(temp.resolve("live/SCAN.json"));
    assertThat(output.path("flags").toString()).contains(Scans.FLAG);
    var age = output.at("/cases/0/fields/age");
    assertThat(age.path("value").asInt()).isEqualTo(40);
    var span = age.at("/provenance/0");
    assertThat(TRANSCRIPT.substring(span.path("start").asInt(), span.path("end").asInt()))
        .isEqualTo(span.path("quote").asText());
    assertThat(Json.read(Scans.fixture(fixtures, "SCAN")).at("/request/max_tokens").asInt())
        .isEqualTo(900);

    new Pipeline(docs, catalog, fixtures, temp.resolve("replay")).run("replay", new Recording(), "");
    assertThat(Json.read(temp.resolve("replay/SCAN.json"))).isEqualTo(output);

    var api =
        MockMvcBuilders.standaloneSetup(
                new ReviewApi(docs, temp.resolve("live"), catalog, temp.resolve("r"), fixtures))
            .build();
    api.perform(get("/api/documents/SCAN"))
        .andExpect(jsonPath("$.text").value(TRANSCRIPT))
        .andExpect(jsonPath("$.transcribed").value(true))
        .andExpect(jsonPath("$.format").value("PDF"));
    api.perform(get("/api/documents/SCAN/original"))
        .andExpect(status().isOk())
        .andExpect(content().contentType("application/pdf"));

    var empty = temp.resolve("no-recordings");
    new Pipeline(docs, catalog, empty, temp.resolve("unrecorded")).run("replay", new Recording(), "");
    assertThat(Json.read(temp.resolve("unrecorded/SCAN.json")).path("flags").toString())
        .contains("unsupported_format");
  }
}
