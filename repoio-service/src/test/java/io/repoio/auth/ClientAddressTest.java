package io.repoio.auth;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class ClientAddressTest {
  @Test
  void theFirstForwardedAddressIsTheCaller() {
    assertThat(ClientAddress.of("203.0.113.7, 172.18.0.9", "172.18.0.4")).isEqualTo("203.0.113.7");
    assertThat(ClientAddress.of("2001:db8::1", "172.18.0.4")).isEqualTo("2001:db8::1");
  }

  @Test
  void anythingElseIsTheConnectionsOwnAddress() {
    assertThat(ClientAddress.of(null, "172.18.0.4")).isEqualTo("172.18.0.4");
    assertThat(ClientAddress.of("unknown, 1.2.3.4", "172.18.0.4")).isEqualTo("172.18.0.4");
    assertThat(ClientAddress.of("'; DROP TABLE x", "172.18.0.4")).isEqualTo("172.18.0.4");
  }
}
