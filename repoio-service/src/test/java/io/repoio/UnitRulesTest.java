package io.repoio;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.repoio.auth.PasswordHasher;
import io.repoio.auth.PasswordPolicy;
import io.repoio.entities.Domains;
import io.repoio.entities.EntityValidator;
import io.repoio.golden.GoldenRecordResourceAccess;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** Rules that need no database. */
class UnitRulesTest {
  static final ObjectMapper M = new ObjectMapper();
  static final Domains D = new Domains(M);
  static final EntityValidator V = D.get("customer").validator();

  @Test
  void argon2idRoundTripAndTemporaryPasswordsMeetThePolicy() {
    PasswordHasher h = new PasswordHasher();
    String hash = h.hash("Correct horse 42");
    assertThat(hash).startsWith("$argon2id$v=19$m=19456,t=2,p=1$");
    assertThat(h.verify("Correct horse 42", hash)).isTrue();
    assertThat(h.verify("Correct horse 43", hash)).isFalse();
    assertThat(h.verify("x", "not-a-hash")).isFalse();
    assertThat(h.hash("same")).isNotEqualTo(h.hash("same"));
    for (int i = 0; i < 50; i++) {
      assertThat(PasswordPolicy.check(h.temporaryPassword(), "old", "user")).isEmpty();
    }
  }

  @Test
  void customerRules() {
    ObjectNode c = M.valueToTree(Fixtures.validCustomer());
    assertThat(V.validate(c, false).valid()).isTrue();
    c.put("masterId", "GR-C-000001");
    assertThat(V.validate(c, false).errors()).extracting(e -> e.rule()).contains("readOnly");
    ObjectNode partial = M.valueToTree(Map.of("email", "orders@example.com"));
    assertThat(V.validate(partial, true).valid()).isTrue();
    assertThat(V.validate(partial, false).valid()).isFalse();
    ObjectNode dup = M.valueToTree(Map.of("salesAreas", List.of(
        Map.of("salesOrg", "1", "distChannel", "1", "division", "1"),
        Map.of("salesOrg", "1", "distChannel", "1", "division", "1", "priceList", "02"))));
    assertThat(V.validate(dup, true).errors()).extracting(e -> e.path() + " " + e.rule())
        .contains("$.salesAreas[1] unique");
  }

  @Test
  void everyDomainHasAContractAndAMasterIdPattern() {
    assertThat(D.all()).extracting(Domains.Domain::name)
        .containsExactly("customer", "vendor", "product", "employee");
    for (Domains.Domain d : D.all()) {
      assertThat(d.masterId().matcher(d.example()).matches()).as(d.name()).isTrue();
      assertThat(d.fields()).as(d.name()).isNotEmpty();
      assertThat(d.validator().validate(M.createObjectNode(), false).valid()).as(d.name() + " empty").isFalse();
      if (!"customer".equals(d.name())) { // a customer also needs account type and a sales area
        ObjectNode named = M.createObjectNode().put(Domains.camel(d.nameColumn()), "Sample name");
        assertThat(d.validator().validate(named, false).valid()).as(d.name() + " named").isTrue();
      }
    }
    assertThat(D.get("product").nameColumn()).isEqualTo("title");
    assertThat(D.get("customer").byColumn("state_id").parent()).isEqualTo("address");
    assertThat(D.get("customer").byColumn("national_id").classification()).isEqualTo("restricted");
    assertThat(D.get("customer").byColumn("sales_areas").array()).isTrue();
  }

  @Test
  void domainRules() {
    ObjectNode banks = M.valueToTree(Map.of("name", "Al Ahram Paper", "banks", List.of(
        Map.of("bankKey", "NBE", "accountNumber", "1001"), Map.of("bankKey", "NBE", "accountNumber", "1001"))));
    assertThat(D.get("vendor").validator().validate(banks, false).errors()).extracting(e -> e.path() + " " + e.rule())
        .contains("$.banks[1] unique");
    ObjectNode isbn = M.valueToTree(Map.of("title", "Arabic Grammar 4", "isbn", "12345"));
    assertThat(D.get("product").validator().validate(isbn, false).errors()).extracting(e -> e.path() + " " + e.rule())
        .contains("$.isbn pattern");
    ObjectNode unknown = M.valueToTree(Map.of("name", "x", "colour", "red"));
    assertThat(D.get("employee").validator().validate(unknown, false).valid()).isFalse();
  }

  @Test
  void maskingFollowsClassification() {
    assertThat(GoldenRecordResourceAccess.mask("29001011234567", "restricted", true)).isEqualTo("••••••••••4567");
    assertThat(GoldenRecordResourceAccess.mask("+201001234567", "personal", false)).isEqualTo("+20•••••••567");
    assertThat(GoldenRecordResourceAccess.mask("+201001234567", "personal", true)).isEqualTo("+201001234567");
    assertThat(GoldenRecordResourceAccess.mask("Cairo", null, false)).isEqualTo("Cairo");
    // a short value never shows itself through its mask
    for (String s : new String[] {"7", "1234", "1234567"}) {
      assertThat(GoldenRecordResourceAccess.mask(s, "restricted", true)).isEqualTo("••••");
      assertThat(GoldenRecordResourceAccess.mask(s, "confidential", false)).isEqualTo("••••");
    }
    assertThat(GoldenRecordResourceAccess.mask("12345678", "restricted", true)).isEqualTo("••••5678");
    // the repository owner's masking rule (ADR-0028)
    assertThat(GoldenRecordResourceAccess.mask("a.hassan@example.com", "confidential", "email", false)).isEqualTo("a•••@example.com");
    assertThat(GoldenRecordResourceAccess.mask("a.hassan@example.com", "confidential", "email", true)).isEqualTo("a.hassan@example.com");
    assertThat(GoldenRecordResourceAccess.mask("123456789", "restricted", "full", true)).isEqualTo("••••••••");
    assertThat(GoldenRecordResourceAccess.mask("123456789", "none", "full", false)).isEqualTo("123456789");
  }
}
