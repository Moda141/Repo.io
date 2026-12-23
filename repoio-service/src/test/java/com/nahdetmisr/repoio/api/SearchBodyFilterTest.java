package com.nahdetmisr.repoio.api;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;

class SearchBodyFilterTest {
  private static String query(String json) {
    return SearchBodyFilter.query(json.getBytes(StandardCharsets.UTF_8));
  }

  @Test
  void filtersBecomeTheQueryOfTheSameRead() {
    assertThat(query("{\"q\":\"+20 100 & {x}\",\"rule\":[\"a\",\"b\"],\"limit\":50,\"none\":null}")).isEqualTo("?q=%2B20%20100%20%26%20%7Bx%7D&rule=a&rule=b&limit=50");
    assertThat(query("{}")).isEmpty();
  }

  @Test
  void anythingElseIsRefused() {
    assertThat(query("[1]")).isNull();
    assertThat(query("{\"q\":{\"a\":1}}")).isNull();
    assertThat(query("not json")).isNull();
    assertThat(query("")).isNull();
  }
}
