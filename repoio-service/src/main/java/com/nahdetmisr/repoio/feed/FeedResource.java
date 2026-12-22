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
import java.time.format.DateTimeParseException;
import java.util.List;
import java.util.Set;

/** Feeds (openspec/changes/feeds-announcements): everyone reads what is for them, stewards and admins write. */
@Path("/api/v1/feeds")
@Produces(MediaType.APPLICATION_JSON)
@PermitAll
public class FeedResource {
  private static final Set<String> DOMAINS = Set.of("customer", "vendor", "product", "employee"), TYPES = Set.of("post", "request", "match", "setup"),
      ONLY = Set.of("important", "following", "saved");
  private static final int POST = 2000, COMMENT = 1000, KEPT = 500;

  public record NewPost(String domain, String body) {}

  public record NewComment(String item, String body) {}

  public record Like(String item, boolean liked) {}

  public record Preferences(List<String> domains, List<String> records, List<String> saved) {}

  private final FeedStore feed;
  private final Discussion discussion;
  private final FollowedRecords records;

  public FeedResource(FeedStore feed, Discussion discussion, FollowedRecords records) {
    this.feed = feed;
    this.discussion = discussion;
    this.records = records;
  }

  @GET
  public FeedStore.Page page(@QueryParam("domain") String domain, @QueryParam("type") String type, @QueryParam("q") String q, @QueryParam("only") String only,
      @QueryParam("item") String item, @QueryParam("before") String before, @QueryParam("beforeKey") String beforeKey, @Context SecurityContext sc) {
    if (domain != null && !DOMAINS.contains(domain) || type != null && !TYPES.contains(type) || only != null && !ONLY.contains(only)
        || (before == null) != (beforeKey == null)) {
      throw ProblemException.badRequest("bad_filter", "Unknown filter.");
    }
    OffsetDateTime at;
    try {
      at = before == null ? null : OffsetDateTime.parse(before);
    } catch (DateTimeParseException e) {
      throw ProblemException.badRequest("bad_filter", "before is the time of the last item, as it was sent.");
    }
    return feed.page(me(sc), new FeedStore.Query(domain, type, q == null || q.isBlank() ? null : q.trim(), only, item, at, beforeKey));
  }

  /** What changed on the golden records the caller follows, newest first. Read from the lake, so apart from the stream. */
  @GET
  @Path("/records")
  public List<FollowedRecords.Change> records(@Context SecurityContext sc) {
    return records.of(me(sc), feed.preference(me(sc).id()).records());
  }

  @POST
  @Path("/posts")
  @Consumes(MediaType.APPLICATION_JSON)
  @RolesAllowed({Role.STEWARD_NAME, Role.ADMIN_NAME})
  public Response post(NewPost in, @Context SecurityContext sc) {
    if (in == null || in.domain() == null || !DOMAINS.contains(in.domain())) {
      throw ProblemException.badRequest("unknown_domain", "A post is for one domain: customer, vendor, product or employee.");
    }
    return Response.status(201).entity(item(me(sc), discussion.post(in.domain(), me(sc).id(), me(sc).username(), text(in.body(), POST)))).build();
  }

  @DELETE
  @Path("/posts/{id}")
  public Response deletePost(@PathParam("id") long id, @Context SecurityContext sc) {
    discussion.deletePost(id, me(sc).username(), others(discussion.post(id).orElse(null), sc));
    return Response.noContent().build();
  }

  @POST
  @Path("/comments")
  @Consumes(MediaType.APPLICATION_JSON)
  @RolesAllowed({Role.STEWARD_NAME, Role.ADMIN_NAME})
  public Response comment(NewComment in, @Context SecurityContext sc) {
    FeedStore.Item i = item(me(sc), in == null ? null : in.item());
    if (i.deleted()) {
      throw ProblemException.conflict("post_deleted", "The post was deleted.");
    }
    discussion.comment(i.key(), me(sc).id(), me(sc).username(), text(in.body(), COMMENT));
    return Response.status(201).entity(item(me(sc), i.key())).build();
  }

  @DELETE
  @Path("/comments/{id}")
  public Response deleteComment(@PathParam("id") long id, @Context SecurityContext sc) {
    discussion.deleteComment(id, me(sc).username(), others(discussion.comment(id).orElse(null), sc));
    return Response.noContent().build();
  }

  /** Likes an item, or a comment of one ("comment:" and its number); liked false takes it back. */
  @PUT
  @Path("/likes")
  @Consumes(MediaType.APPLICATION_JSON)
  @RolesAllowed({Role.STEWARD_NAME, Role.ADMIN_NAME})
  public FeedStore.Item like(Like in, @Context SecurityContext sc) {
    String key = in == null ? null : in.item();
    if (key != null && key.matches("comment:\\d{1,18}")) {
      Discussion.Written c = discussion.comment(Long.parseLong(key.substring(8))).filter(x -> !x.deleted()).orElseThrow(FeedResource::missing);
      item(me(sc), c.item());
      discussion.like(key, me(sc).id(), in.liked());
      return item(me(sc), c.item());
    }
    String k = item(me(sc), key).key();
    discussion.like(k, me(sc).id(), in.liked());
    return item(me(sc), k);
  }

  @GET
  @Path("/preferences")
  public FeedStore.Preference preferences(@Context SecurityContext sc) {
    return feed.preference(me(sc).id());
  }

  @PUT
  @Path("/preferences")
  @Consumes(MediaType.APPLICATION_JSON)
  public Response prefer(Preferences in, @Context SecurityContext sc) {
    if (in == null || in.domains() == null || !DOMAINS.containsAll(in.domains()) || !kept(in.records()) || !kept(in.saved())) {
      throw ProblemException.badRequest("bad_preferences", "Send domains, records and saved items, at most " + KEPT + " of each.");
    }
    feed.prefer(me(sc).id(), in.domains(), in.records(), in.saved());
    return Response.noContent().build();
  }

  /** Everything until now is read. */
  @POST
  @Path("/visited")
  public Response visited(@Context SecurityContext sc) {
    feed.visited(me(sc).id());
    return Response.noContent().build();
  }

  private static boolean kept(List<String> l) {
    return l != null && l.size() <= KEPT && l.stream().allMatch(x -> x != null && x.length() <= 200);
  }

  /** Whether an admin removes what someone else wrote; refuses anyone else. */
  private static boolean others(Discussion.Written w, SecurityContext sc) {
    if (w == null || w.deleted()) {
      throw missing();
    }
    boolean mine = w.author().equals(me(sc).id());
    if (!mine && !me(sc).has(Role.ADMIN)) {
      throw ProblemException.forbidden("not_author", "Only the author or an admin removes it.");
    }
    return !mine;
  }

  private FeedStore.Item item(UserPrincipal me, String key) {
    List<FeedStore.Item> l = key == null ? List.of() : feed.item(me, key);
    if (l.isEmpty()) {
      throw missing();
    }
    return l.get(0);
  }

  private static ProblemException missing() {
    return ProblemException.notFound("No such item.");
  }

  private static String text(String s, int max) {
    String t = s == null ? "" : s.trim();
    if (t.isEmpty() || t.length() > max) {
      throw ProblemException.badRequest("bad_text", "Write at most " + max + " characters.");
    }
    return t;
  }

  private static UserPrincipal me(SecurityContext sc) {
    return (UserPrincipal) sc.getUserPrincipal();
  }
}
