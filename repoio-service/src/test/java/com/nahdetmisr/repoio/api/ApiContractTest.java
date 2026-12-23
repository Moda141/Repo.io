package com.nahdetmisr.repoio.api;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

class ApiContractTest {
  @Test
  void everyReferenceResolvesInsideTheDocument() {
    JsonNode doc = ApiContract.read();
    int[] refs = {0};
    walk(doc, doc, refs);
    assertThat(refs[0]).isGreaterThan(100);
    assertThat(doc.at("/components/schemas/entity.changeRequest").isObject()).isTrue();
    assertThat(doc.path("paths").size()).isGreaterThan(80);
  }

  private static void walk(JsonNode node, JsonNode doc, int[] refs) {
    if (node.path("$ref").isTextual()) {
      String ref = node.path("$ref").asText();
      assertThat(ref).startsWith("#/");
      assertThat(doc.at(ref.substring(1)).isMissingNode()).as(ref).isFalse();
      refs[0]++;
    }
    node.forEach(x -> walk(x, doc, refs));
  }
}
