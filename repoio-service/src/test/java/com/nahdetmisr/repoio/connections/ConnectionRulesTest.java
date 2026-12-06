package com.nahdetmisr.repoio.connections;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.nahdetmisr.repoio.api.ProblemException;
import org.junit.jupiter.api.Test;

/** What people paste as the C4C address becomes the OData service root (ADR-0030); only https is accepted. */
class ConnectionRulesTest {
  @Test
  void theServiceRootComesFromWhatPeoplePaste() {
    assertThat(ConnectionResource.serviceRoot("my123456.crm.ondemand.com"))
        .isEqualTo("https://my123456.crm.ondemand.com/sap/c4c/odata/v1/c4codataapi");
    assertThat(ConnectionResource.serviceRoot("https://my123456.crm.ondemand.com/sap/c4c/odata/v1/c4codataapi/CorporateAccountCollection?$top=5"))
        .isEqualTo("https://my123456.crm.ondemand.com/sap/c4c/odata/v1/c4codataapi");
    assertThat(ConnectionResource.serviceRoot(" 'https://my1.crm.ondemand.com/sap/c4c/odata/v1/c4codataapi/$metadata' "))
        .isEqualTo("https://my1.crm.ondemand.com/sap/c4c/odata/v1/c4codataapi");
  }

  @Test
  void onlyHttpsAddressesAreAccepted() {
    assertThatThrownBy(() -> ConnectionResource.serviceRoot("http://my1.crm.ondemand.com")).isInstanceOf(ProblemException.class);
    assertThatThrownBy(() -> ConnectionResource.serviceRoot("")).isInstanceOf(ProblemException.class);
  }

  @Test
  void withoutAStoreNothingIsSavedOrRead() {
    OpenBaoSecretStore none = new OpenBaoSecretStore("", "repoio", "");
    assertThat(none.available()).isFalse();
    assertThatThrownBy(() -> none.get("connections/x")).isInstanceOf(ProblemException.class);
  }
}
