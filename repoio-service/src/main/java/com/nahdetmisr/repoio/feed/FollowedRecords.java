package com.nahdetmisr.repoio.feed;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.nahdetmisr.repoio.auth.Role;
import com.nahdetmisr.repoio.auth.UserPrincipal;
import com.nahdetmisr.repoio.entities.Domains;
import com.nahdetmisr.repoio.golden.GoldenMasking;
import com.nahdetmisr.repoio.golden.GoldenStore;
import com.nahdetmisr.repoio.golden.Lake;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.function.Function;

/**
 * What changed on the golden records a person follows (openspec/changes/feeds-announcements): the change log is read for
 * those records only, by the column it is sorted on, never for a whole load. Values are masked as on the record's page.
 */
public class FollowedRecords {
  static final int RECORDS = 100, ROWS = 400, SHOWN = 6, CHANGES = 50;

  public record Field(String field, String oldValue, String newValue) {}

  /** One change of one record: fields holds the first ones, count all of them; source: the record it came from. */
  public record Change(String key, OffsetDateTime at, String domain, String record, String name, String source, int count, List<Field> fields) {}

  private final Lake lake;
  private final List<String> names;
  private final Function<String, Domains.Domain> domains;

  public FollowedRecords(Lake lake, List<String> names, Function<String, Domains.Domain> domains) {
    this.lake = lake;
    this.names = names;
    this.domains = domains;
  }

  private record Read(Domains.Domain domain, CompletableFuture<ArrayNode> changes, CompletableFuture<ArrayNode> titles) {}

  public List<Change> of(UserPrincipal me, List<String> followed) {
    if (!lake.configured() || followed.isEmpty()) {
      return List.of();
    }
    // the ones followed last come last in the list
    List<String> ids = followed.subList(Math.max(0, followed.size() - RECORDS), followed.size());
    List<Read> reads = new ArrayList<>();
    for (String n : names) {
      Domains.Domain d = domains.apply(n);
      Object[] mine = ids.stream().filter(i -> d.masterId().matcher(i).matches()).distinct().toArray();
      if (mine.length > 0) {
        String in = "master_id IN (" + String.join(", ", Collections.nCopies(mine.length, "?")) + ")";
        reads.add(new Read(d, lake.async("SELECT master_id, field, old_value, new_value, source_key, to_iso8601(changed_at) AS changed_at FROM golden."
            + d.name() + "_change_log WHERE " + in + " AND changed_at > current_timestamp - INTERVAL '" + FeedStore.DAYS + "' DAY ORDER BY changed_at DESC LIMIT " + ROWS, mine),
            lake.async("SELECT master_id, " + d.nameColumn() + " AS name FROM golden." + d.name() + " WHERE " + in, mine)));
      }
    }
    List<Change> out = new ArrayList<>();
    reads.forEach(r -> out.addAll(changes(me, r)));
    out.sort(Comparator.comparing(Change::at).reversed());
    return out.size() > CHANGES ? List.copyOf(out.subList(0, CHANGES)) : out;
  }

  private static List<Change> changes(UserPrincipal me, Read r) {
    Domains.Domain d = r.domain();
    Domains.Field f = d.byColumn(d.nameColumn());
    boolean privileged = me.has(Role.STEWARD) || me.has(Role.ADMIN);
    Map<String, String> titles = new LinkedHashMap<>();
    GoldenStore.get(r.titles()).forEach(x -> titles.put(x.path("master_id").asText(),
        text(f == null ? x.get("name") : GoldenMasking.maskValue(x.get("name"), f.classification(), f.mask(), privileged))));
    Map<String, List<JsonNode>> groups = new LinkedHashMap<>();
    GoldenStore.get(r.changes()).forEach(x -> groups.computeIfAbsent(x.path("master_id").asText() + ":" + x.path("changed_at").asText(), k -> new ArrayList<>()).add(x));
    List<Change> out = new ArrayList<>();
    groups.forEach((k, rows) -> {
      JsonNode first = rows.get(0);
      String id = first.path("master_id").asText();
      List<Field> fields = rows.stream().limit(SHOWN).map(x -> GoldenMasking.maskChange(d, camel(x), me))
          .map(x -> new Field(x.path("field").asText(), text(x.get("oldValue")), text(x.get("newValue")))).toList();
      out.add(new Change("golden:" + k, OffsetDateTime.parse(first.path("changed_at").asText()), d.name(), id, titles.get(id), text(first.get("source_key")), rows.size(), fields));
    });
    return out;
  }

  private static ObjectNode camel(JsonNode row) {
    ObjectNode o = JsonNodeFactory.instance.objectNode();
    row.fields().forEachRemaining(e -> o.set(Domains.camel(e.getKey()), e.getValue()));
    return o;
  }

  private static String text(JsonNode n) {
    return n == null || n.isNull() || n.isMissingNode() ? null : n.asText();
  }
}
