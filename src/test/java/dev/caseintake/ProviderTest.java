package dev.caseintake;

import static org.assertj.core.api.Assertions.*;

import com.sun.net.httpserver.HttpServer;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class ProviderTest {
  @TempDir Path temp;

  @Test
  void recordsAttemptsRedactsHeadersAndResumesWithoutNetwork() throws Exception {
    var calls = new AtomicInteger();
    var stub = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    stub.createContext(
        "/",
        exchange -> {
          assertThat(exchange.getRequestHeaders().getFirst("Authorization"))
              .isEqualTo("Bearer sample-test-only");
          boolean limited = calls.incrementAndGet() == 1;
          String body =
              limited
                  ? "{\"error\":\"wait sample-test-only in org_0123456789abcdefghijklmn\"}"
                  : "{\"choices\":[{\"message\":{\"content\":\"{\\\"cases\\\":[],\\\"flags\\\":[]}\"}}]}";
          byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
          exchange.getResponseHeaders().add("Retry-After", "0");
          exchange.sendResponseHeaders(limited ? 429 : 200, bytes.length);
          exchange.getResponseBody().write(bytes);
          exchange.close();
        });
    stub.start();
    var provider =
        new HttpModel(
            URI.create("http://127.0.0.1:" + stub.getAddress().getPort() + "/"),
            "local",
            "demo",
            "sample-test-only",
            0,
            Duration.ofSeconds(10));
    var fixture = temp.resolve("sample.json");
    var catalog = Json.parse("{\"fields\":[]}");
    try {
      provider.predict(fixture, "digest", catalog, "example");
    } finally {
      stub.stop(0);
    }
    assertThat(calls.get()).isEqualTo(2);
    assertThat(Files.readString(fixture))
        .doesNotContain("sample-test-only")
        .doesNotContain("org_0123456789abcdefghijklmn")
        .contains("org_[redacted]");
    assertThat(Json.read(fixture).required("attempts")).hasSize(2);
    assertThat(
            provider.predict(fixture, "digest", catalog, "example").reply().get("cases").isEmpty())
        .isTrue();
    assertThatThrownBy(() -> new Recording().predict(fixture, "changed", catalog, "edited source"))
        .hasMessageContaining("Source differs");
  }
}
