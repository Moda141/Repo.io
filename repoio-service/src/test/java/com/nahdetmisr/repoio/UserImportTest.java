package com.nahdetmisr.repoio;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import io.dropwizard.testing.junit5.DropwizardAppExtension;
import io.dropwizard.testing.junit5.DropwizardExtensionsSupport;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

/** Users from the Excel template (ADR-0026): every row checked, bad rows never created, Admin only. */
@ExtendWith(DropwizardExtensionsSupport.class)
class UserImportTest {
  static final DropwizardAppExtension<RepoioConfiguration> APP = AppTestBase.dev();
  static final String XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  static final List<String> HEAD = List.of("employee_id", "name_ar", "name_en", "email", "job_title_en",
      "job_title_ar", "team_id", "manager_email");

  static byte[] xlsx(List<List<String>> rows) throws Exception {
    try (XSSFWorkbook wb = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
      Sheet s = wb.createSheet("Users");
      for (int r = 0; r < rows.size(); r++) {
        Row row = s.createRow(r);
        for (int c = 0; c < rows.get(r).size(); c++) {
          row.createCell(c).setCellValue(rows.get(r).get(c));
        }
      }
      wb.write(out);
      return out.toByteArray();
    }
  }

  @Test
  void dryRunReportsEachRowAndCreatesNothing() throws Exception {
    String t = UUID.randomUUID().toString().substring(0, 8);
    byte[] file = xlsx(List.of(HEAD,
        List.of("E-" + t, "منى سامي", "Mona Samy", "mona." + t + "@example.com", "Data steward", "أمين بيانات", "t-mdm", ""),
        List.of("F-" + t, "كريم حسن", "Karim Hassan", "not-an-email", "Analyst", "محلل", "t-mdm", ""),
        List.of("E-" + t, "تكرار", "Duplicate", "mona." + t + "@example.com", "", "", "", "")));
    Http admin = Fixtures.admin(APP.getLocalPort());
    Http.Res r = admin.upload("/api/v1/users/import", file, XLSX);
    assertThat(r.status()).isEqualTo(200);
    JsonNode rows = r.body().path("rows");
    assertThat(r.body().path("committed").asBoolean()).isFalse();
    assertThat(rows.get(0).path("status").asText()).isEqualTo("ready");
    assertThat(rows.get(0).path("line").asInt()).isEqualTo(2);
    assertThat(rows.get(1).path("status").asText()).isEqualTo("error");
    assertThat(rows.get(1).path("errors").get(0).path("rule").asText()).isEqualTo("format");
    assertThat(rows.get(1).path("errors").get(0).path("messageAr").asText()).isNotBlank();
    assertThat(rows.get(2).path("status").asText()).isEqualTo("error");
    assertThat(rows.get(2).toString()).contains("duplicate");
    assertThat(admin.get("/api/v1/users").body().toString()).doesNotContain("mona." + t);
  }

  @Test
  void commitCreatesOnlyValidRowsWithATemporaryPassword() throws Exception {
    String t = UUID.randomUUID().toString().substring(0, 8);
    byte[] file = xlsx(List.of(HEAD,
        List.of("G-" + t, "سارة عادل", "Sara Adel", "sara." + t + "@example.com", "Steward", "أمين", "t-mdm", "mohamed@example.com"),
        List.of("", "", "", "broken", "", "", "", "")));
    Http admin = Fixtures.admin(APP.getLocalPort());
    Http.Res r = admin.upload("/api/v1/users/import?commit=true", file, XLSX);
    assertThat(r.body().path("committed").asBoolean()).isTrue();
    assertThat(r.body().path("valid").asInt()).isEqualTo(1);
    assertThat(r.body().path("invalid").asInt()).isEqualTo(1);
    JsonNode created = r.body().path("rows").get(0);
    assertThat(created.path("status").asText()).isEqualTo("created");
    String temp = created.path("temporaryPassword").asText();
    assertThat(temp).hasSize(16);
    JsonNode users = admin.get("/api/v1/users").body();
    assertThat(users.toString()).contains("sara." + t).doesNotContain("password_hash").doesNotContain("passwordHash");
    Http.Res in = new Http(APP.getLocalPort()).signIn("sara." + t + "@example.com", temp);
    assertThat(in.status()).isEqualTo(200);
    assertThat(in.body().path("mustChangePassword").asBoolean()).isTrue();
    assertThat(in.body().path("roles").size()).isZero();
  }

  @Test
  void missingColumnsAndUnreadableFilesAreRefused() throws Exception {
    Http admin = Fixtures.admin(APP.getLocalPort());
    byte[] noEmail = xlsx(List.of(List.of("employee_id", "name_ar"), List.of("X1", "اسم")));
    Http.Res r = admin.upload("/api/v1/users/import", noEmail, XLSX);
    assertThat(r.status()).isEqualTo(400);
    assertThat(r.code()).isEqualTo("missing_columns");
    assertThat(r.body().path("detail").asText()).contains("email");
    Http.Res bad = admin.upload("/api/v1/users/import", "PK not really excel".getBytes(StandardCharsets.UTF_8), XLSX);
    assertThat(bad.code()).isEqualTo("unreadable_file");
  }

  @Test
  void csvIsAcceptedToo() {
    String t = UUID.randomUUID().toString().substring(0, 8);
    String csv = "﻿" + String.join(",", HEAD) + "\nH-" + t + ",\"اسم, بفاصلة\",Name," + "h." + t
        + "@example.com,,,,\n";
    Http.Res r = Fixtures.admin(APP.getLocalPort())
        .upload("/api/v1/users/import", csv.getBytes(StandardCharsets.UTF_8), "text/csv");
    assertThat(r.body().path("rows").get(0).path("status").asText()).isEqualTo("ready");
  }

  @Test
  void onlyAnAdminImportsOrAssignsRoles() {
    Http steward = Fixtures.user(APP.getLocalPort(), "STEWARD", "REQUESTER");
    assertThat(steward.upload("/api/v1/users/import", "a,b\n".getBytes(StandardCharsets.UTF_8), "text/csv").status())
        .isEqualTo(403);
    assertThat(steward.get("/api/v1/users").status()).isEqualTo(403);
  }

  @Test
  void anAdminCannotRemoveTheirOwnAdminRole() {
    Http admin = Fixtures.admin(APP.getLocalPort());
    String id = admin.get("/api/v1/auth/me").body().path("user").path("id").asText();
    assertThat(admin.put("/api/v1/users/" + id + "/roles", Map.of("roles", List.of("STEWARD"))).status())
        .isEqualTo(409);
  }

  /** p1-trial: the Create user form gives the account a temporary password, to change at the first sign-in. */
  @Test
  void aUserCreatedInTheFormSignsInWithATemporaryPassword() {
    String t = UUID.randomUUID().toString().substring(0, 8);
    Http admin = Fixtures.admin(APP.getLocalPort());
    Http.Res bad = admin.post("/api/v1/users", Map.of("employee_id", "M-" + t, "name_en", "Form User", "email",
        "form." + t + "@example.com", "mobile", "call me"));
    assertThat(bad.status()).isEqualTo(400);
    assertThat(bad.body().toString()).contains("mobile");
    Http.Res r = admin.post("/api/v1/users", Map.of("employee_id", "M-" + t, "name_en", "Form User", "name_ar", "مستخدم",
        "email", "form." + t + "@example.com", "mobile", "+20 100 123 4567"));
    assertThat(r.status()).as(String.valueOf(r.body())).isEqualTo(201);
    String temp = r.body().path("temporaryPassword").asText();
    assertThat(temp).hasSize(16);
    assertThat(r.body().path("user").path("mobile").asText()).isEqualTo("+20 100 123 4567");
    assertThat(r.body().path("user").path("source").asText()).isEqualTo("manual");
    Http.Res in = new Http(APP.getLocalPort()).signIn("form." + t + "@example.com", temp);
    assertThat(in.status()).isEqualTo(200);
    assertThat(in.body().path("mustChangePassword").asBoolean()).isTrue();
    String id = r.body().path("user").path("id").asText();
    assertThat(admin.put("/api/v1/users/" + id + "/roles", Map.of("roles", List.of("STEWARD"))).status()).isEqualTo(200);
    JsonNode hist = admin.get("/api/v1/users/" + id + "/history").body();
    assertThat(hist.toString()).contains("\"create\"").contains("\"roles\"").contains("\"signin\"");
    assertThat(admin.post("/api/v1/users", Map.of("employee_id", "M-" + t, "name_en", "Again", "email", "form." + t + "@example.com"))
        .status()).isEqualTo(400);
    Http steward = Fixtures.user(APP.getLocalPort(), "STEWARD");
    assertThat(steward.post("/api/v1/users", Map.of("employee_id", "X", "name_en", "X", "email", "x@example.com")).status()).isEqualTo(403);
  }
}
