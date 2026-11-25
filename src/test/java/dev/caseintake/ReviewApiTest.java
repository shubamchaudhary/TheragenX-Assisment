package dev.caseintake;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.nio.file.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.*;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class ReviewApiTest {
  @TempDir Path temp;
  MockMvc api;
  Path out;
  String revision;

  @BeforeEach
  void setup() throws Exception {
    var docs = Files.createDirectory(temp.resolve("reports"));
    out = Files.createDirectory(temp.resolve("out"));
    var cat = temp.resolve("catalog.json");
    Files.writeString(
        cat,
        """
        {"catalog_version":"t","sections":[{"id":"m","label":"Measurements"}],
         "fields":[{"id":"size","label":"Size","section":"m","type":"integer"}]}
        """);
    Files.writeString(docs.resolve("X.txt"), "Subject: Example report\n\nExample text.");
    Files.writeString(
        out.resolve("X.json"),
        "{\"document_id\":\"X\",\"cases\":[{\"case_index\":0,\"fields\":{\"size\":{\"status\":\"unknown\"}}}],\"flags\":[]}");
    api =
        MockMvcBuilders.standaloneSetup(new ReviewApi(docs, out, cat, temp.resolve("decisions")))
            .build();
    var detail = api.perform(get("/api/documents/X")).andExpect(status().isOk()).andReturn();
    revision = Json.parse(detail.getResponse().getContentAsString()).get("revision").asText();
  }

  @Test
  void servesThreeContractsAndMissingDocument() throws Exception {
    api.perform(get("/api/catalog")).andExpect(jsonPath("$.fields[0].id").value("size"));
    api.perform(get("/api/documents"))
        .andExpect(jsonPath("$[0].caseCount").value(1))
        .andExpect(jsonPath("$[0].title").value("Example report"));
    api.perform(get("/api/documents/missing")).andExpect(status().isNotFound());
  }

  @Test
  void persistsEditsSeparatelyAndRejectsStaleWrites() throws Exception {
    var edit = Json.object().put("action", "edited").put("revision", revision).put("value", 3);
    var path = "/api/documents/X/cases/0/fields/size";
    api.perform(patch(path).contentType(MediaType.APPLICATION_JSON).content(edit.toString()))
        .andExpect(status().isOk());
    api.perform(patch(path).contentType(MediaType.APPLICATION_JSON).content(edit.toString()))
        .andExpect(status().isConflict());
    api.perform(get("/api/documents/X"))
        .andExpect(jsonPath("$.reviews['0/size'].value").value(3))
        .andExpect(jsonPath("$.extraction.cases[0].fields.size.status").value("unknown"));
    api.perform(get("/api/documents")).andExpect(jsonPath("$[0].reviewed").value(1));
  }

  @Test
  void signsOnlyAFullyDecidedCaseAndThenLocksIt() throws Exception {
    String sign = "/api/documents/X/cases/0/sign";
    var signer = Json.object().put("revision", revision).put("reviewer", "Dr Reviewer");
    api.perform(post(sign).contentType(MediaType.APPLICATION_JSON).content(signer.toString()))
        .andExpect(status().isConflict())
        .andExpect(status().reason(org.hamcrest.Matchers.containsString("1 field is still open")));
    var accept = Json.object().put("action", "accepted").put("revision", revision);
    String field = "/api/documents/X/cases/0/fields/size";
    api.perform(patch(field).contentType(MediaType.APPLICATION_JSON).content(accept.toString()))
        .andExpect(status().isOk());
    api.perform(
            post(sign)
                .contentType(MediaType.APPLICATION_JSON)
                .content(signer.deepCopy().put("reviewer", "  ").toString()))
        .andExpect(status().isBadRequest());
    api.perform(
            post(sign)
                .contentType(MediaType.APPLICATION_JSON)
                .content(signer.deepCopy().put("revision", "stale").toString()))
        .andExpect(status().isConflict());
    api.perform(post(sign).contentType(MediaType.APPLICATION_JSON).content(signer.toString()))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$['0'].reviewer").value("Dr Reviewer"));
    api.perform(get("/api/documents/X"))
        .andExpect(jsonPath("$.signoffs['0'].reviewer").value("Dr Reviewer"))
        .andExpect(jsonPath("$.checks[0][0].id").value("case_elements"));
    api.perform(get("/api/documents")).andExpect(jsonPath("$[0].signed").value(1));
    var change =
        Json.object()
            .put("action", "rejected")
            .put("revision", revision)
            .set("previous", Json.object().put("action", "accepted"));
    api.perform(patch(field).contentType(MediaType.APPLICATION_JSON).content(change.toString()))
        .andExpect(status().isConflict())
        .andExpect(status().reason(org.hamcrest.Matchers.containsString("locked")));
    api.perform(post(sign).contentType(MediaType.APPLICATION_JSON).content(signer.toString()))
        .andExpect(status().isConflict());
  }

  @Test
  void invalidCatalogFailsLoudlyWithTheFieldName() throws Exception {
    Files.writeString(
        temp.resolve("catalog.json"),
        """
        {"catalog_version":"t","sections":[{"id":"m","label":"Measurements"}],
         "fields":[{"id":"size","label":"Size","section":"other","type":"integer"}]}
        """);
    api.perform(get("/api/catalog"))
        .andExpect(status().isInternalServerError())
        .andExpect(status().reason(org.hamcrest.Matchers.containsString("Field 'size'")));
  }

  @Test
  void invalidEditLeavesNoDecision() throws Exception {
    String body =
        Json.object()
            .put("action", "edited")
            .put("revision", revision)
            .put("value", "invalid")
            .toString();
    api.perform(
            patch("/api/documents/X/cases/0/fields/size")
                .contentType(MediaType.APPLICATION_JSON)
                .content(body))
        .andExpect(status().isBadRequest());
    api.perform(get("/api/documents")).andExpect(jsonPath("$[0].reviewed").value(0));
  }
}
