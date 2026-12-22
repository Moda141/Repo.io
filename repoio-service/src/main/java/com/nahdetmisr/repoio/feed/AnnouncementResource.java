package com.nahdetmisr.repoio.feed;

import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.auth.Role;
import com.nahdetmisr.repoio.auth.UserPrincipal;
import jakarta.annotation.security.PermitAll;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.core.SecurityContext;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

/** Announcements (openspec/changes/feeds-announcements): admins write them, each user reads the ones for them. */
@Path("/api/v1/announcements")
@Produces(MediaType.APPLICATION_JSON)
@RolesAllowed(Role.ADMIN_NAME)
public class AnnouncementResource {
  private static final Set<String> TYPES = Set.of("info", "maintenance", "release"), ROLES = Set.of(Role.ADMIN_NAME, Role.STEWARD_NAME, Role.REQUESTER_NAME);

  /** audience: "all" or "role" with its role; revision: the one that was loaded, when changing. */
  public record Input(Integer revision, String type, String titleEn, String titleAr, String bodyEn, String bodyAr, String audience, String role,
      OffsetDateTime from, OffsetDateTime until, boolean pinned, boolean publish) {}

  public record Reach(int users) {}

  private final AnnouncementStore store;

  public AnnouncementResource(AnnouncementStore store) {
    this.store = store;
  }

  @GET
  public List<AnnouncementStore.Announcement> list() {
    return store.all();
  }

  @GET
  @Path("/current")
  @PermitAll
  public List<AnnouncementStore.Announcement> current(@Context SecurityContext sc) {
    return store.reaching(((UserPrincipal) sc.getUserPrincipal()).roles().stream().map(Enum::name).collect(Collectors.toSet()));
  }

  /** How many active users an audience has today. */
  @GET
  @Path("/reach")
  public Reach reach(@QueryParam("role") String role) {
    if (role != null && !ROLES.contains(role)) {
      throw ProblemException.badRequest("unknown_role", "Choose one of the roles.");
    }
    return new Reach(store.reach(role));
  }

  @POST
  @Consumes(MediaType.APPLICATION_JSON)
  public Response create(Input in, @Context SecurityContext sc) {
    AnnouncementStore.Content c = content(in, false);
    return Response.status(201).entity(one(store.create(c, in.publish(), me(sc)))).build();
  }

  @PUT
  @Path("/{id}")
  @Consumes(MediaType.APPLICATION_JSON)
  public AnnouncementStore.Announcement save(@PathParam("id") long id, Input in, @Context SecurityContext sc) {
    AnnouncementStore.Announcement a = one(id);
    if (!Set.of("draft", "scheduled", "live").contains(a.state())) {
      throw ProblemException.conflict("announcement_over", "An ended announcement does not change: duplicate it.");
    }
    AnnouncementStore.Content c = content(in, !"draft".equals(a.state()));
    if (in.revision() == null) {
      throw ProblemException.badRequest("revision_required", "Send the revision you loaded.");
    }
    store.save(a, in.revision(), c, in.publish(), me(sc));
    return one(id);
  }

  @POST
  @Path("/{id}/retire")
  public AnnouncementStore.Announcement retire(@PathParam("id") long id, @Context SecurityContext sc) {
    if (!Set.of("scheduled", "live").contains(one(id).state())) {
      throw ProblemException.conflict("not_published", "Only a scheduled or live announcement is retired.");
    }
    store.retire(id, me(sc));
    return one(id);
  }

  @DELETE
  @Path("/{id}")
  public Response delete(@PathParam("id") long id, @Context SecurityContext sc) {
    if (!"draft".equals(one(id).state())) {
      throw ProblemException.conflict("not_draft", "Only a draft is deleted. Retire a published announcement.");
    }
    store.delete(id, me(sc));
    return Response.noContent().build();
  }

  private AnnouncementStore.Announcement one(long id) {
    return store.get(id).orElseThrow(() -> ProblemException.notFound("No such announcement."));
  }

  private static AnnouncementStore.Content content(Input in, boolean published) {
    if (in == null || in.type() == null || !TYPES.contains(in.type())) {
      throw ProblemException.badRequest("unknown_type", "Choose information, maintenance or release.");
    }
    String te = text(in.titleEn()), ta = text(in.titleAr()), be = text(in.bodyEn()), ba = text(in.bodyAr());
    if (te.isEmpty() || ta.isEmpty() || te.length() > 120 || ta.length() > 120 || be.length() > 400 || ba.length() > 400) {
      throw ProblemException.badRequest("bad_text", "Write a title in Arabic and English (120 characters) and a text of at most 400.");
    }
    if ("domain".equals(in.audience())) {
      throw ProblemException.badRequest("domain_grants_later", "An audience by domain waits for role to domain grants (M5).");
    }
    boolean role = "role".equals(in.audience());
    if (!role && !"all".equals(in.audience()) || role && (in.role() == null || !ROLES.contains(in.role()))) {
      throw ProblemException.badRequest("bad_audience", "Choose everyone, or one role.");
    }
    if (in.from() != null && in.until() != null && !in.until().isAfter(in.from())) {
      throw ProblemException.badRequest("bad_window", "The end is after the start.");
    }
    if ((in.publish() || published) && (in.from() == null || in.until() != null && !in.until().isAfter(OffsetDateTime.now()))) {
      throw ProblemException.badRequest("bad_window", "A published announcement has a start, and an end that is not past.");
    }
    return new AnnouncementStore.Content(in.type(), te, ta, be, ba, role ? in.role() : null, in.from(), in.until(), in.pinned());
  }

  private static String text(String s) {
    return s == null ? "" : s.trim();
  }

  private static String me(SecurityContext sc) {
    return sc.getUserPrincipal().getName();
  }
}
