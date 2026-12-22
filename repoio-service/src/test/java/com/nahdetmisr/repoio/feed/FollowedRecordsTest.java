package com.nahdetmisr.repoio.feed;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.nahdetmisr.repoio.auth.Role;
import com.nahdetmisr.repoio.auth.UserPrincipal;
import com.nahdetmisr.repoio.entities.Domains;
import com.nahdetmisr.repoio.golden.Lake;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import org.junit.jupiter.api.Test;

/** Changes of followed golden records: only theirs are read, one entry per change, masked for the reader. */
class FollowedRecordsTest {
  private static final ObjectMapper M = new ObjectMapper();
  private final List<String> asked = new ArrayList<>();
  private final List<Object> params = new ArrayList<>();

  /** Answers the change log and the names with fixed rows, and keeps what was asked. */
  private final Lake lake = new Lake() {
    @Override
    public boolean configured() {
      return true;
    }

    @Override
    public CompletableFuture<ArrayNode> async(String sql, Object... p) {
      asked.add(sql);
      params.addAll(List.of(p));
      try {
        return CompletableFuture.completedFuture((ArrayNode) M.readTree(sql.contains("_change_log") ? """
            [{"master_id":"GR-C-000001","field":"email","old_value":"a@b.com","new_value":"c@b.com","source_key":"c4c:1","changed_at":"2026-12-22T10:00:00.000000Z"},
             {"master_id":"GR-C-000001","field":"name","old_value":"A","new_value":"B","source_key":"c4c:1","changed_at":"2026-12-22T10:00:00.000000Z"},
             {"master_id":"GR-C-000001","field":"name","old_value":null,"new_value":"A","source_key":"c4c:1","changed_at":"2026-12-20T10:00:00.000000Z"}]"""
            : "[{\"master_id\":\"GR-C-000001\",\"name\":\"B\"}]"));
      } catch (java.io.IOException e) {
        throw new IllegalStateException(e);
      }
    }

    @Override
    public CompletableFuture<ArrayNode> async(Set<String> json, String sql, Object... p) {
      return async(sql, p);
    }

    @Override
    public ArrayNode query(String sql, Object... p) {
      return async(sql, p).join();
    }

    @Override
    public ArrayNode query(Set<String> json, String sql, Object... p) {
      return async(sql, p).join();
    }
  };
  private final Domains domains = new Domains(M);
  private final FollowedRecords records = new FollowedRecords(lake, Domains.NAMES, domains::get);
  private final UserPrincipal reader = new UserPrincipal(UUID.randomUUID(), "r", "R", Set.of(Role.REQUESTER), false);

  @Test
  void readsOnlyWhatIsFollowed() {
    assertThat(records.of(reader, List.of())).isEmpty();
    assertThat(records.of(reader, List.of("not a record", "GR-C-1' OR 1=1"))).isEmpty();
    assertThat(asked).isEmpty();
    records.of(reader, List.of("GR-C-000001"));
    assertThat(asked).hasSize(2).allMatch(s -> s.contains("WHERE master_id IN (?)") && s.contains("golden.customer"));
    assertThat(params).containsOnly("GR-C-000001");
  }

  @Test
  void oneEntryPerChange() {
    List<FollowedRecords.Change> l = records.of(reader, List.of("GR-C-000001"));
    assertThat(l).hasSize(2);
    assertThat(l.get(0).count()).isEqualTo(2);
    assertThat(l.get(0).record()).isEqualTo("GR-C-000001");
    assertThat(l.get(1).fields().get(0).oldValue()).isNull();
    // a value the schema classifies does not reach someone who may not see it
    if (domains.get("customer").byColumn("email").classification() != null) {
      assertThat(l.get(0).fields().toString()).doesNotContain("a@b.com");
    }
  }
}
