package com.nahdetmisr.repoio.system;

import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.auth.Role;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.SecurityContext;
import java.time.OffsetDateTime;
import java.util.List;
import org.jdbi.v3.core.Jdbi;

/** System configuration (openspec/changes/system-settings): Admins read and change the platform's settings. */
@Path("/api/v1/system-settings")
@Produces(MediaType.APPLICATION_JSON)
@RolesAllowed(Role.ADMIN_NAME)
public class SystemSettingsResource {
  /** What the backup service last reported about one kind of copy. */
  public record Copy(String kind, OffsetDateTime lastAt, int copies, Long sizeKb, Long freeKb, OffsetDateTime checkedAt) {}

  public record Settings(SystemSettings.Session session, SystemSettings.Backup backup, SystemSettings.DataQuality dataQuality, List<Copy> backupStatus) {}

  /** The values sent; a missing one is refused, never read as zero. */
  public record SessionIn(Integer idleMinutes, Integer absoluteHours) {}

  public record BackupIn(Boolean enabled, Integer copies) {}

  public record DataQualityIn(Double repositoryThreshold, Double sourceThreshold, String approvalFor, Integer previewSample) {}

  private final Jdbi jdbi;
  private final SystemSettings settings;

  public SystemSettingsResource(Jdbi jdbi, SystemSettings settings) {
    this.jdbi = jdbi;
    this.settings = settings;
  }

  @GET
  public Settings get() {
    return new Settings(settings.session(), settings.backup(), settings.dataQuality(), jdbi.withHandle(h -> h.createQuery(
            "SELECT kind, last_at, copies, size_kb, free_kb, checked_at FROM backup_status ORDER BY kind")
        .map((rs, ctx) -> new Copy(rs.getString("kind"), rs.getObject("last_at", OffsetDateTime.class), rs.getInt("copies"),
            (Long) rs.getObject("size_kb"), (Long) rs.getObject("free_kb"), rs.getObject("checked_at", OffsetDateTime.class))).list()));
  }

  @PUT
  @Path("/session")
  @Consumes(MediaType.APPLICATION_JSON)
  public Settings session(SessionIn in, @Context SecurityContext sc) {
    if (in == null || in.idleMinutes() == null || in.absoluteHours() == null) {
      throw ProblemException.badRequest("values_required", "Send idleMinutes and absoluteHours.");
    }
    settings.save(new SystemSettings.Session(in.idleMinutes(), in.absoluteHours()), sc.getUserPrincipal().getName());
    return get();
  }

  @PUT
  @Path("/backup")
  @Consumes(MediaType.APPLICATION_JSON)
  public Settings backup(BackupIn in, @Context SecurityContext sc) {
    if (in == null || in.enabled() == null || in.copies() == null) {
      throw ProblemException.badRequest("values_required", "Send enabled and copies.");
    }
    settings.save(new SystemSettings.Backup(in.enabled(), in.copies()), sc.getUserPrincipal().getName());
    return get();
  }

  @PUT
  @Path("/dataQuality")
  @Consumes(MediaType.APPLICATION_JSON)
  public Settings dataQuality(DataQualityIn in, @Context SecurityContext sc) {
    if (in == null || in.repositoryThreshold() == null || in.sourceThreshold() == null || in.approvalFor() == null || in.previewSample() == null) {
      throw ProblemException.badRequest("values_required", "Send repositoryThreshold, sourceThreshold, approvalFor and previewSample.");
    }
    settings.save(new SystemSettings.DataQuality(in.repositoryThreshold(), in.sourceThreshold(), in.approvalFor(), in.previewSample()),
        sc.getUserPrincipal().getName());
    return get();
  }
}
