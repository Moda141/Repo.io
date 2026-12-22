package com.nahdetmisr.repoio;

import com.fasterxml.jackson.annotation.JsonProperty;
import io.dropwizard.core.Configuration;
import io.dropwizard.db.DataSourceFactory;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;

/** Service configuration (config.yml). Secrets and hosts come from environment variables. */
public class RepoioConfiguration extends Configuration {

  @Valid @NotNull private DataSourceFactory database = new DataSourceFactory();

  /** "dev" on local Docker; anything else is treated as a real environment (ADR-0026). */
  @NotNull private String environment = "prod";

  /** Password of the first account, admin; used only while the user table is empty. */
  private String bootstrapAdminPassword = "";

  @Valid @NotNull private SessionSettings session = new SessionSettings();

  /** JDBC URL of Trino's Iceberg catalog, e.g. jdbc:trino://trino:8080/lake. Empty: golden reads answer 503. */
  private String trinoUrl = "";

  @JsonProperty public String getTrinoUrl() { return trinoUrl; }
  @JsonProperty public void setTrinoUrl(String u) { this.trinoUrl = u == null ? "" : u.trim(); }

  /** Airflow's API address, e.g. http://airflow:8080, and its API user (Key Vault in production). Empty: Run now answers 503. */
  private String airflowApiUrl = "";
  private String airflowUser = "";
  private String airflowPassword = "";

  /** The secret store for connection credentials (ADR-0030): OpenBao's address and the file holding the service's token. */
  private String secretsUrl = "";
  private String secretsTokenFile = "";
  private String secretsMount = "repoio";

  /** A company network's root certificate for HTTPS to C4C (PEM text or a file path); empty for none. */
  private String c4cCaCertificate = "";

  /** The golden records' search projection (ADR-0014): OpenSearch, inside the platform's network. Empty: golden records are not searched. */
  private String searchUrl = "";

  @JsonProperty public String getSearchUrl() { return searchUrl; }
  @JsonProperty public void setSearchUrl(String u) { this.searchUrl = u == null ? "" : u.trim(); }

  /** Tries data quality tests on a sample: the runs worker's address, inside the platform's network. Empty: previews answer 503. */
  private String dqPreviewUrl = "";

  @JsonProperty public String getDqPreviewUrl() { return dqPreviewUrl; }
  @JsonProperty public void setDqPreviewUrl(String u) { this.dqPreviewUrl = u == null ? "" : u.trim(); }

  @JsonProperty public String getC4cCaCertificate() { return c4cCaCertificate; }
  @JsonProperty public void setC4cCaCertificate(String c) { this.c4cCaCertificate = c == null ? "" : c; }

  @JsonProperty public String getSecretsUrl() { return secretsUrl; }
  @JsonProperty public void setSecretsUrl(String u) { this.secretsUrl = u == null ? "" : u.trim(); }
  @JsonProperty public String getSecretsTokenFile() { return secretsTokenFile; }
  @JsonProperty public void setSecretsTokenFile(String f) { this.secretsTokenFile = f == null ? "" : f.trim(); }
  @JsonProperty public String getSecretsMount() { return secretsMount; }
  @JsonProperty public void setSecretsMount(String m) { this.secretsMount = m == null || m.isBlank() ? "repoio" : m.trim(); }

  @JsonProperty public String getAirflowApiUrl() { return airflowApiUrl; }
  @JsonProperty public void setAirflowApiUrl(String u) { this.airflowApiUrl = u == null ? "" : u.trim(); }
  @JsonProperty public String getAirflowUser() { return airflowUser; }
  @JsonProperty public void setAirflowUser(String u) { this.airflowUser = u == null ? "" : u; }
  @JsonProperty public String getAirflowPassword() { return airflowPassword; }
  @JsonProperty public void setAirflowPassword(String p) { this.airflowPassword = p == null ? "" : p; }

  @JsonProperty("database")
  public DataSourceFactory getDataSourceFactory() { return database; }

  @JsonProperty("database")
  public void setDataSourceFactory(DataSourceFactory f) { this.database = f; }

  @JsonProperty public String getEnvironment() { return environment; }
  @JsonProperty public void setEnvironment(String e) { this.environment = e == null ? "prod" : e.trim(); }

  @JsonProperty public String getBootstrapAdminPassword() { return bootstrapAdminPassword; }
  @JsonProperty public void setBootstrapAdminPassword(String p) { this.bootstrapAdminPassword = p == null ? "" : p; }

  @JsonProperty public SessionSettings getSession() { return session; }
  @JsonProperty public void setSession(SessionSettings s) { this.session = s; }

  public boolean isDev() { return "dev".equalsIgnoreCase(environment); }

  /** Session lifetime: ends after idle minutes without a request, or after absolute hours. */
  public static class SessionSettings {
    @Min(1) @Max(480) private int idleMinutes = 30;
    @Min(1) @Max(72) private int absoluteHours = 12;

    @JsonProperty public int getIdleMinutes() { return idleMinutes; }
    @JsonProperty public void setIdleMinutes(int v) { this.idleMinutes = v; }
    @JsonProperty public int getAbsoluteHours() { return absoluteHours; }
    @JsonProperty public void setAbsoluteHours(int v) { this.absoluteHours = v; }
  }
}
