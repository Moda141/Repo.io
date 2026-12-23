package com.nahdetmisr.repoio.jobs;

import com.nahdetmisr.repoio.auth.Role;
import com.nahdetmisr.repoio.golden.Lake;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;

/** The mastering job's streams as the job reports them, with what each holds in Quarantine (openspec/changes/stream-status). */
@Path("/api/v1/streams")
@Produces(MediaType.APPLICATION_JSON)
@RolesAllowed({Role.STEWARD_NAME, Role.ADMIN_NAME})
public class StreamResource {
  /** held, heldLastHour: null when the lake does not answer. */
  public record Stream(String domain, List<StreamStatus.Part> parts, List<StreamStatus.Waiting> history, Long held, Long heldLastHour) {}

  private final StreamStatus status;
  private final Lake lake;

  public StreamResource(StreamStatus status, Lake lake) {
    this.status = status;
    this.lake = lake;
  }

  @GET
  public List<Stream> streams() {
    Map<String, List<StreamStatus.Part>> parts = status.byDomain();
    Map<String, List<StreamStatus.Waiting>> history = status.lastHour();
    Map<String, CompletableFuture<long[]>> held = new LinkedHashMap<>();
    if (lake.configured()) {
      parts.keySet().forEach(d -> held.put(d, held(d)));  // d is one of the four domains (V34)
    }
    return parts.entrySet().stream().map(e -> {
      long[] h = held.containsKey(e.getKey()) ? held.get(e.getKey()).join() : null;
      return new Stream(e.getKey(), e.getValue(), history.getOrDefault(e.getKey(), List.of()), h == null ? null : h[0], h == null ? null : h[1]);
    }).toList();
  }

  private CompletableFuture<long[]> held(String domain) {
    return lake.async("SELECT count(*) AS held, count_if(received_at > CAST(current_timestamp AT TIME ZONE 'UTC' AS timestamp(6)) - INTERVAL '1' HOUR) "
        + "AS recent FROM quarantine." + domain + " WHERE status = 'open'")
        .thenApply(r -> r.isEmpty() ? new long[] {0, 0} : new long[] {r.get(0).path("held").asLong(), r.get(0).path("recent").asLong()})
        .exceptionally(x -> null);  // the streams are still answered without their held records
  }
}
