package com.nahdetmisr.repoio;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.nahdetmisr.repoio.auth.PasswordHasher;
import com.nahdetmisr.repoio.auth.PasswordPolicy;
import com.nahdetmisr.repoio.customers.CustomerValidator;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** Rules that need no database. */
class UnitRulesTest {
  static final ObjectMapper M = new ObjectMapper();
  static final CustomerValidator V = new CustomerValidator(M);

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
}
