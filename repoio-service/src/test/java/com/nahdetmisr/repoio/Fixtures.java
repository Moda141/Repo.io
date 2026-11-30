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

  /**
   * The platform starts empty (openspec/changes/model-driven-mastering): like a user, the admin creates
   * &lt;domain&gt;-master in every domain and publishes a model into it, so requests can name them. Idempotent.
   */
  public static void repositories(int port) {
    Http admin = admin(port);
    for (String d : List.of("customer", "vendor", "product", "author", "employee", "store")) {
      String name = d + "-master";
      Http.Res existing = admin.get("/api/v1/repositories/" + name);
      if (existing.status() == 200 && existing.body().path("status").asText().equals("active")) {
        continue;
      }
      if (existing.status() == 404) {
        Http.Res c = admin.post("/api/v1/repositories", Map.of("name", name, "domain", d, "displayName", d + " master"));
        assertThat(c.status()).as(c.body().toString()).isEqualTo(201);
        existing = c;
      }
      String repoId = existing.body().path("id").asText();
      String nameAttr = admin.get("/api/v1/domains/" + d + "/attributes").body().path("nameAttribute").asText();
      Http.Res m = admin.post("/api/v1/models", Map.of("repositoryId", repoId, "name", d + " model", "attributes", List.of(nameAttr)));
      assertThat(m.status()).as(m.body().toString()).isEqualTo(201);
      Http.Res p = admin.post("/api/v1/models/" + m.body().path("id").asText() + "/publish", null);
      assertThat(p.status()).as(p.body().toString()).isEqualTo(200);
    }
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
