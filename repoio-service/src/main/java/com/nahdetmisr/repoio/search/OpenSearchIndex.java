package com.nahdetmisr.repoio.search;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Optional;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/** The golden records' index in OpenSearch, one alias per domain. A search never waits long for it. */
public final class OpenSearchIndex implements GoldenSearch.Index {
  private static final Logger LOG = LoggerFactory.getLogger(OpenSearchIndex.class);
  private static final ObjectMapper M = new ObjectMapper();
  private final HttpClient http = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).connectTimeout(Duration.ofSeconds(1)).build();
  private final String url;

  public OpenSearchIndex(String url) {
    this.url = url == null ? "" : url.trim().replaceAll("/+$", "");
  }

  @Override
  public Optional<JsonNode> search(List<String> domains, JsonNode body) {
    if (url.isEmpty()) {
      return Optional.empty();
    }
    String names = domains.stream().map(d -> "golden-" + d).collect(Collectors.joining(","));
    try {
      HttpResponse<String> r = http.send(HttpRequest.newBuilder(URI.create(url + "/" + names + "/_search?ignore_unavailable=true"))
          .timeout(Duration.ofSeconds(4)).header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofString(body.toString())).build(),
          HttpResponse.BodyHandlers.ofString());
      if (r.statusCode() != 200) {
        LOG.warn("the search index answered {}", r.statusCode());
        return Optional.empty();
      }
      return Optional.of(M.readTree(r.body()));
    } catch (IOException e) {
      LOG.warn("the search index does not answer: {}", e.toString());
      return Optional.empty();
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      return Optional.empty();
    }
  }
}
