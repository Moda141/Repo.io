package com.nahdetmisr.repoio;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import io.dropwizard.testing.junit5.DropwizardAppExtension;
import io.dropwizard.testing.junit5.DropwizardExtensionsSupport;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

/** Reference data from its Excel template to a form's choices (openspec/changes/reference-data). */
@ExtendWith(DropwizardExtensionsSupport.class)
class RefDataTest {
  static final String URL = TestDb.freshDatabase();
  static final DropwizardAppExtension<RepoioConfiguration> APP = AppTestBase.app(URL, "dev", "admin");
  static final String L = "/api/v1/refdata/lists";

  static String name(Http u) {
    return u.get("/api/v1/auth/me").body().path("user").path("username").asText();
  }

  static Http.Res upload(Http u, String code, String csv, boolean commit) {
    return u.upload(L + "/" + code + "/upload?commit=" + commit + "&file=values.csv", csv.getBytes(StandardCharsets.UTF_8), "text/csv");
  }

  static String list(Http owner, Http backup, Map<String, Object> more) {
    Map<String, Object> b = new java.util.HashMap<>(Map.of("nameAr", "المحافظات", "nameEn", "Governorate", "kind", "flat", "backup", name(backup),
        "scope", List.of(Map.of("domain", "customer", "system", "c4c"), Map.of("domain", "customer", "system", "erp"))));
    b.putAll(more);
    Http.Res r = owner.post(L, b);
    assertThat(r.status()).as(r.body().toString()).isEqualTo(201);
    return r.body().path("code").asText();
  }

  static Http.Res decide(Http u, String code, String what, Object body) {
    String id = u.get(L + "/" + code).body().path("list").path("open").path("id").asText();
    return u.post(L + "/" + code + "/batches/" + id + "/" + what, body);
  }

  @Test
  void fromTheTemplateToAFormsChoices() {
    int port = APP.getLocalPort();
    Http owner = Fixtures.user(port, "STEWARD"), backup = Fixtures.user(port, "STEWARD"), other = Fixtures.user(port, "STEWARD");
    Http requester = Fixtures.user(port, "REQUESTER");
    String gov = list(owner, backup, Map.of());
    assertThat(gov).isEqualTo("GOVERNORATE");
    assertThat(owner.bytes(L + "/" + gov + "/template.xlsx")).startsWith((byte) 'P', (byte) 'K');

    String csv = "code,name_ar,name_en,code_c4c,code_erp,systems\n01,القاهرة,Cairo,,C,\n02,الجيزة,Giza,,,c4c\n02,مكرر,Twice,,,\n03,,No Arabic,,,\n";
    JsonNode check = upload(owner, gov, csv, false).body();
    assertThat(check.path("committed").asBoolean()).isFalse();
    assertThat(List.of(check.path("added").asInt(), check.path("rejected").asInt())).containsExactly(2, 2);
    assertThat(upload(owner, gov, csv, true).body().path("committed").asBoolean()).isTrue();
    // proposed values are no choices yet; a second file waits; the owner's own batch is the backup's to decide
    String form = L + "/" + gov + "/values?domain=customer&system=";
    assertThat(requester.get(form + "c4c").body()).isEmpty();
    assertThat(upload(other, gov, "code,name_ar,name_en\n09,ا,X\n", true).code()).isEqualTo("batch_waiting");
    assertThat(decide(owner, gov, "approve", Map.of()).code()).isEqualTo("not_the_approver");
    assertThat(decide(backup, gov, "approve", Map.of()).body().path("version").asInt()).isEqualTo(1);
    // filtered by system on the server, and never without one
    assertThat(requester.get(form + "c4c").body()).hasSize(2);
    JsonNode erp = requester.get(form + "erp").body();
    assertThat(erp).hasSize(1);
    assertThat(erp.get(0).path("codes").path("erp").asText()).isEqualTo("C");
    assertThat(requester.get(L + "/" + gov + "/values").code()).isEqualTo("system_required");
    assertThat(requester.get(L + "/" + gov).status()).isEqualTo(403);

    // a child list: parents must be approved values; a parent with children cannot be retired
    String ter = list(owner, backup, Map.of("nameEn", "Territory", "kind", "parent", "parentList", gov));
    JsonNode t = upload(other, ter, "code,name_ar,name_en,parent_code\nT1,مدينة نصر,Nasr City,01\nT2,غلط,Wrong,77\n", true).body();
    assertThat(List.of(t.path("added").asInt(), t.path("rejected").asInt())).containsExactly(1, 1);
    assertThat(decide(owner, ter, "approve", Map.of()).status()).isEqualTo(200);
    assertThat(requester.get(L + "/" + ter + "/values?domain=customer&system=c4c&parent=01").body()).hasSize(1);
    assertThat(requester.get(L + "/" + ter + "/values?domain=customer&system=c4c&parent=02").body()).isEmpty();
    assertThat(owner.post(L + "/" + gov + "/values/01/retire", null).code()).isEqualTo("has_children");
    assertThat(owner.delete(L + "/" + gov).code()).isEqualTo("list_in_use");

    // a retired value is no longer offered and still in the list
    assertThat(other.post(L + "/" + gov + "/values/02/retire", null).status()).isEqualTo(200);
    assertThat(decide(owner, gov, "reject", Map.of()).code()).isEqualTo("note_required");
    assertThat(decide(owner, gov, "approve", Map.of()).body().path("retired").asInt()).isEqualTo(1);
    assertThat(requester.get(form + "c4c").body()).hasSize(1);
    assertThat(owner.get(L + "/" + gov).body().path("values")).hasSize(2);
    assertThat(Fixtures.admin(port).get("/api/v1/audit?area=setting&q=governorate").body().toString()).contains("refdata:propose", "refdata:approve");
  }

  @Test
  void aTreeOffersItsLeavesAndItsTemplateReadsBack() {
    int port = APP.getLocalPort();
    Http owner = Fixtures.user(port, "STEWARD"), backup = Fixtures.user(port, "STEWARD");
    String code = list(owner, backup, Map.of("nameEn", "Product group", "kind", "levels", "leavesOnly", true,
        "levels", List.of(Map.of("ar", "فئة", "en", "Category"), Map.of("ar", "مجموعة", "en", "Group"))));
    assertThat(upload(owner, code, "code,name_ar,name_en,level,parent_code\nB,كتب,Books,1,\nB1,مدرسي,School,2,B\n", true).body().path("added").asInt()).isEqualTo(2);
    assertThat(decide(backup, code, "approve", Map.of("note", "ok")).status()).isEqualTo(200);
    JsonNode v = owner.get(L + "/" + code + "/values?domain=customer&system=c4c").body();
    assertThat(v).hasSize(1);
    assertThat(v.get(0).path("code").asText()).isEqualTo("B1");
    // the list's own template, uploaded unchanged, changes nothing
    byte[] file = owner.bytes(L + "/" + code + "/template.xlsx");
    JsonNode same = owner.upload(L + "/" + code + "/upload?commit=true", file, "application/octet-stream").body();
    assertThat(same.path("unchanged").asInt()).as(same.toString()).isEqualTo(2);
    assertThat(same.path("committed").asBoolean()).isFalse();
  }

  /** An administrator does what a steward does, and still not alone: their own batch is the backup's to decide. */
  @Test
  void anAdministratorKeepsListsButDecidesNothingOfTheirOwn() {
    int port = APP.getLocalPort();
    Http admin = Fixtures.admin(port), steward = Fixtures.user(port, "STEWARD"), onlyAdmin = Fixtures.user(port, "ADMIN");
    assertThat(onlyAdmin.get("/api/v1/auth/me").body().path("roles").toString()).contains("ADMIN", "STEWARD", "REQUESTER");
    String code = list(admin, onlyAdmin, Map.of("nameEn", "Admin list"));
    assertThat(upload(admin, code, "code,name_ar,name_en\n01,ا,A\n", true).body().path("added").asInt()).isEqualTo(1);
    assertThat(decide(admin, code, "approve", Map.of()).code()).isEqualTo("not_the_approver");
    assertThat(decide(onlyAdmin, code, "approve", Map.of()).status()).isEqualTo(200);
    // the role itself is still what was assigned: the user list says administrator, nothing more
    String id = onlyAdmin.get("/api/v1/auth/me").body().path("user").path("id").asText();
    admin.get("/api/v1/users").body().forEach(u -> {
      if (u.path("id").asText().equals(id)) {
        assertThat(u.path("roles")).hasSize(1);
      }
    });
    assertThat(steward.get("/api/v1/users").status()).isEqualTo(403);
  }

  @Test
  void whoMayCreate() {
    int port = APP.getLocalPort();
    Http s = Fixtures.user(port, "STEWARD");
    Map<String, Object> b = new java.util.HashMap<>(Map.of("nameAr", "ا", "nameEn", "A list", "kind", "flat", "backup", name(s),
        "scope", List.of(Map.of("domain", "customer", "system", "c4c"))));
    assertThat(s.post(L, b).code()).isEqualTo("bad_backup");
    b.put("scope", List.of(Map.of("domain", "author", "system", "c4c")));
    assertThat(s.post(L, b).code()).isEqualTo("bad_scope");
    assertThat(Fixtures.user(port, "REQUESTER").post(L, b).status()).isEqualTo(403);
  }
}
