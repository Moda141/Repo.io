package com.nahdetmisr.repoio.golden;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.entities.Domains;
import com.nahdetmisr.repoio.modeling.ModelAttributes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.function.BiFunction;

/**
 * The ratings of the golden records a page shows (openspec/changes/record-rating), made when they are read: age, open
 * requests and waiting pairs change without the record being rebuilt. Read by master ID, never a whole golden table.
 */
@Path("/api/v1/goldenRecords/{domain}/ratings")
@Produces(MediaType.APPLICATION_JSON)
public class RatingResource {
  private static final ObjectMapper M = new ObjectMapper();
  private static final int MOST = 200;

  private final Lake store;
  private final ModelAttributes attributes;
  private final BiFunction<String, List<String>, Set<String>> openRequests;

  /** openRequests: of a domain's master IDs, the ones with a change request on its way. */
  public RatingResource(Lake store, ModelAttributes attributes, BiFunction<String, List<String>, Set<String>> openRequests) {
    this.store = store;
    this.attributes = attributes;
    this.openRequests = openRequests;
  }

  @GET
  public ObjectNode ratings(@PathParam("domain") String domain, @QueryParam("id") List<String> id) {
    Domains.Domain d = attributes.golden(domain);
    List<String> ids = GoldenListQuery.clean(id).stream().distinct().sorted().toList();
    if (ids.isEmpty() || ids.size() > MOST || !ids.stream().allMatch(i -> d.masterId().matcher(i).matches())) {
      throw ProblemException.badRequest("rating_ids", "Send 1 to " + MOST + " master IDs like " + d.example() + ".");
    }
    String in = " IN (" + GoldenListQuery.marks(ids.size()) + ")";
    // from the start of the day, so the same page asked again is answered from the cache
    String since = LocalDate.now(ZoneOffset.UTC).minusDays(RecordRating.FRESH_DAYS) + " 00:00:00 UTC";
    Object[] rowArgs = new Object[ids.size() + 1];
    rowArgs[0] = since;
    System.arraycopy(ids.toArray(), 0, rowArgs, 1, ids.size());
    var rowsF = store.async(Set.of("source_keys"), "SELECT master_id, quality_score, source_agreement, "
        + "json_format(CAST(source_keys AS JSON)) AS source_keys, changed_at >= CAST(? AS timestamp(6) with time zone) AS fresh "
        + "FROM golden." + d.name() + " WHERE status = 'Active' AND master_id" + in, rowArgs);
    // a pair names a golden record, or a source record that has since become (part of) one
    var pairsF = store.async("WITH g AS (SELECT master_id, source_keys FROM golden." + d.name() + " WHERE master_id" + in + "), "
        + "u AS (SELECT master_id, 'g:' || master_id AS uid FROM g UNION ALL "
        + "SELECT master_id, 'n:' || k FROM g CROSS JOIN UNNEST(source_keys) AS t(k)), "
        + "p AS (SELECT left_uid AS uid FROM matched." + d.name() + "_pairs WHERE status = 'open' UNION "
        + "SELECT right_uid FROM matched." + d.name() + "_pairs WHERE status = 'open') "
        + "SELECT DISTINCT u.master_id FROM u JOIN p ON p.uid = u.uid", ids.toArray());
    Set<String> open = new HashSet<>(openRequests.apply(d.name(), ids));
    for (JsonNode r : GoldenStore.get(pairsF)) {
      open.add(r.path("master_id").asText());
    }
    ObjectNode out = M.createObjectNode();
    out.put("domain", d.name());
    ObjectNode ratings = out.putObject("ratings");
    Instant now = Instant.now();
    for (JsonNode r : GoldenStore.get(rowsF)) {
      String m = r.path("master_id").asText();
      ratings.set(m, RecordRating.of(r, open.contains(m), now));
    }
    return out;
  }
}
