package com.nahdetmisr.repoio;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Creates real users through the real API: admin imports them, assigns roles, and they sign in. */
public final class Fixtures {
  private Fixtures() {}

  public static Http admin(int port) {
    Http a = new Http(port);
    assertThat(a.signIn("admin", "admin").status()).isEqualTo(200);
    return a;
  }

  /** A new user with the given roles, signed in with the temporary password (dev allows "Later"). */
  public static Http user(int port, String... roles) {
    Http admin = admin(port);
    String tag = UUID.randomUUID().toString().substring(0, 8);
    String email = "user." + tag + "@example.com";
    String csv = "employee_id,name_ar,name_en,email,job_title_en,job_title_ar,team_id,manager_email\n"
        + "T-" + tag + ",مستخدم اختبار,Test User " + tag + "," + email + ",Tester,مختبر,t-mdm,\n";
    Http.Res r = admin.upload("/api/v1/users/import?commit=true", csv.getBytes(StandardCharsets.UTF_8), "text/csv");
    assertThat(r.status()).isEqualTo(200);
    JsonNode row = r.body().path("rows").get(0);
    assertThat(row.path("status").asText()).isEqualTo("created");
    String id = row.path("userId").asText();
    assertThat(admin.put("/api/v1/users/" + id + "/roles", Map.of("roles", List.of(roles))).status()).isEqualTo(200);
    Http u = new Http(port);
    assertThat(u.signIn(email, row.path("temporaryPassword").asText()).status()).isEqualTo(200);
    return u;
  }

  public static Map<String, Object> validCustomer() {
    return Map.of(
        "name", "مكتبة الشروق",
        "nameEn", "Al Shorouk Bookshop",
        "accountType", "02",
        "mobile1", "01001234567",
        "taxNumber", "123456789",
        "salesAreas", List.of(Map.of("salesOrg", "1000", "distChannel", "10", "division", "01")));
  }
}
