package dev.caseintake;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.IOException;
import java.net.URI;
import java.net.http.*;
import java.nio.file.*;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.Set;

/**
 * Talks to any OpenAI-compatible chat-completions endpoint. Each attempt is written to the fixture
 * before and after it is sent, with the key and account IDs redacted. Requests are spaced, and 429
 * and 5xx responses are retried using Retry-After. The answer is then read back through
 * {@link Recording}, so live and replay parse replies the same way.
 */
final class HttpModel implements LanguageModel {
  private final HttpClient client =
      HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(15)).build();
  private final URI endpoint;
  private final String provider, model, key;
  private final long spacing;
  private final Duration timeout;
  private final int maxTokens;
  private long nextRequest;
  /** Provider account identifiers that appear in error messages, such as Groq's org IDs. */
  private static final java.util.regex.Pattern ACCOUNT =
      java.util.regex.Pattern.compile("\\borg_[A-Za-z0-9]{16,}\\b");

  /** As the full constructor, with the default completion budget. */
  HttpModel(URI endpoint, String provider, String model, String key, long spacingMs, Duration timeout) {
    this(endpoint, provider, model, key, spacingMs, timeout, Prompt.DEFAULT_MAX_TOKENS);
  }

  /**
   * Validates the settings and prepares the HTTP client.
   *
   * @param endpoint chat-completions URL; must be HTTPS unless it is on this machine
   * @param provider label stored in recordings, for example "groq"
   * @param model the provider's model ID
   * @param key API key sent as a Bearer header; empty for a local server
   * @param spacingMs minimum milliseconds between request starts
   * @param timeout per-request timeout
   * @param maxTokens completion budget for extraction and transcription
   */
  HttpModel(
      URI endpoint,
      String provider,
      String model,
      String key,
      long spacingMs,
      Duration timeout,
      int maxTokens) {
    if (maxTokens <= 0) throw new IllegalArgumentException("MODEL_MAX_TOKENS must be positive");
    this.maxTokens = maxTokens;
    if (!"https".equals(endpoint.getScheme())
        && !("http".equals(endpoint.getScheme())
            && Set.of("localhost", "127.0.0.1", "[::1]").contains(endpoint.getHost())))
      throw new IllegalArgumentException("Remote model endpoints require HTTPS");
    this.endpoint = endpoint;
    this.provider = provider;
    this.model = model;
    this.key = key;
    spacing = Math.max(0, spacingMs);
    if (timeout.isNegative() || timeout.isZero())
      throw new IllegalArgumentException("Model request timeout must be positive");
    this.timeout = timeout;
  }

  /** The provider label, for example "groq". */
  String provider() {
    return provider;
  }

  /** The provider's model ID. */
  String model() {
    return model;
  }

  /**
   * Sends the extraction request (plus the repair message when {@code selector} is set), records
   * every attempt, and returns the recorded answer through {@link Recording}.
   */
  public Prediction predict(
      Path fixture, String digest, JsonNode catalog, String text, Selector selector)
      throws Exception {
    var request = Prompt.request(model, catalog, text, maxTokens);
    if (selector != null) Prompt.focus(request, selector);
    exchange(fixture, digest, request);
    return new Recording().predict(fixture, digest, catalog, text, selector);
  }

  /** Sends scanned pages to a vision model, records the exchange and returns the transcript. */
  @Override
  public String transcribe(Path fixture, String digest, java.util.List<byte[]> pages)
      throws Exception {
    exchange(fixture, digest, Scans.request(model, pages, maxTokens));
    return new Recording().transcribe(fixture, digest, pages);
  }

  /**
   * Sends a chat-completions request and records every attempt, unless an identical request
   * already has a successful recording. Returns once the fixture ends with an HTTP 200 attempt.
   */
  void exchange(Path fixture, String digest, ObjectNode request) throws Exception {
    exchange(fixture, digest, request, null);
  }

  /**
   * As {@link #exchange(Path, String, ObjectNode)}, but a request with "stream": true forwards each
   * text delta to {@code onDelta} as it arrives. The raw event stream is recorded as the body.
   */
  void exchange(
      Path fixture, String digest, ObjectNode request, java.util.function.Consumer<String> onDelta)
      throws Exception {
    var record = Json.object().put("source_sha256", digest).put("provider", provider);
    record.set("request", request);
    var attempts = record.putArray("attempts");
    if (Files.exists(fixture)) {
      var saved = Json.read(fixture);
      if (!saved.path("request").equals(request)
          || !saved.path("source_sha256").asText().equals(digest)
          || !saved.path("provider").asText().equals(provider))
        throw new IOException("Different existing recording. Choose a fresh --fixtures directory.");
      var previous = saved.required("attempts");
      if (previous.path(previous.size() - 1).path("status").asInt() == 200) return;
      previous.forEach(attempts::add);
    }
    var builder =
        HttpRequest.newBuilder(endpoint)
            .timeout(timeout)
            .header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(request.toString()));
    if (!key.isBlank()) builder.header("Authorization", "Bearer " + key);
    for (int attempt = 0; attempt < 3; attempt++) {
      Thread.sleep(Math.max(0, nextRequest - System.currentTimeMillis()));
      nextRequest = System.currentTimeMillis() + spacing;
      var entry = attempts.addObject();
      Json.write(fixture, record);
      HttpResponse<String> result;
      try {
        result =
            onDelta == null
                ? client.send(builder.build(), HttpResponse.BodyHandlers.ofString())
                : streamed(builder.build(), onDelta);
      } catch (IOException failed) {
        entry.put("error", failed.getClass().getSimpleName());
        Json.write(fixture, record);
        if (attempt == 2 || failed instanceof StreamInterrupted) throw failed;
        Thread.sleep(1000L << attempt);
        continue;
      }
      String body = key.isBlank() ? result.body() : result.body().replace(key, "[redacted]");
      body = ACCOUNT.matcher(body).replaceAll("org_[redacted]");
      entry.put("status", result.statusCode());
      try {
        entry.set("body", Json.parse(body));
      } catch (IllegalArgumentException invalid) {
        entry.put("body", body);
      }
      Json.write(fixture, record);
      if (result.statusCode() == 200) return;
      if (attempt == 2 || (result.statusCode() != 429 && result.statusCode() < 500))
        throw new IOException(
            "Model returned HTTP " + result.statusCode() + "; inspect the recording.");
      long seconds = retryDelay(result.headers().firstValue("Retry-After").orElse(""), attempt);
      if (seconds > 60)
        throw new IOException(
            "Quota wait is " + seconds + " seconds. Resume after the quota resets.");
      Thread.sleep(seconds * 1000);
    }
    throw new IOException("Model request failed after retries.");
  }

  /** A stream that broke after text was forwarded. Retrying would repeat that text. */
  static final class StreamInterrupted extends IOException {
    StreamInterrupted(Throwable cause) {
      super("The model stream ended early", cause);
    }
  }

  /** Reads a server-sent event stream line by line and returns it whole for the recording. */
  private HttpResponse<String> streamed(
      HttpRequest request, java.util.function.Consumer<String> onDelta) throws Exception {
    var response = client.send(request, HttpResponse.BodyHandlers.ofLines());
    var raw = new StringBuilder();
    boolean forwarded = false;
    try (var lines = response.body()) {
      for (var line : (Iterable<String>) lines::iterator) {
        raw.append(line).append('\n');
        if (response.statusCode() != 200) continue;
        String delta = Recording.delta(line);
        if (delta != null && !delta.isEmpty()) {
          onDelta.accept(delta);
          forwarded = true;
        }
      }
    } catch (java.io.UncheckedIOException broken) {
      if (forwarded) throw new StreamInterrupted(broken.getCause());
      throw broken.getCause();
    }
    String body = raw.toString();
    return new HttpResponse<>() {
      public int statusCode() {
        return response.statusCode();
      }

      public HttpRequest request() {
        return response.request();
      }

      public java.util.Optional<HttpResponse<String>> previousResponse() {
        return java.util.Optional.empty();
      }

      public HttpHeaders headers() {
        return response.headers();
      }

      public String body() {
        return body;
      }

      public java.util.Optional<javax.net.ssl.SSLSession> sslSession() {
        return response.sslSession();
      }

      public URI uri() {
        return response.uri();
      }

      public HttpClient.Version version() {
        return response.version();
      }
    };
  }

  /**
   * Seconds to wait before retrying.
   *
   * @param header the Retry-After value: seconds or an HTTP date; may be empty
   * @param attempt 0-based attempt number, for the fallback of 1, 2 or 4 seconds
   */
  static long retryDelay(String header, int attempt) {
    try {
      return Math.max(0, Long.parseLong(header));
    } catch (NumberFormatException ignored) {
    }
    try {
      return Math.max(
          0,
          Duration.between(
                  Instant.now(),
                  ZonedDateTime.parse(header, DateTimeFormatter.RFC_1123_DATE_TIME).toInstant())
              .toSeconds());
    } catch (DateTimeException ignored) {
      return 1L << attempt;
    }
  }
}
