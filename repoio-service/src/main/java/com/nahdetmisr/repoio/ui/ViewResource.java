package com.nahdetmisr.repoio.ui;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nahdetmisr.repoio.api.ProblemException;
import jakarta.annotation.security.PermitAll;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.core.SecurityContext;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import java.util.regex.Pattern;
import org.jdbi.v3.core.Jdbi;

/**
 * Saved list views (openspec/changes/saved-list-views): a user's named filter states for a console list page. Private
 * to their owner: every call reads and writes the caller's own views only. UI parameters only, never record values;
 * what a view shows is authorised by the page's own API calls.
 */
@Path("/api/v1/ui-views")
@Produces(MediaType.APPLICATION_JSON)
@PermitAll
public class ViewResource {
  static final Pattern PAGE = Pattern.compile("^[a-z][a-zA-Z0-9.-]{0,63}$");
  static final int MAX_NAME = 60, MAX_STATE = 8192, MAX_PER_PAGE = 50;
  private static final ObjectMapper M = new ObjectMapper();

  /** A saved view. */
  public record View(UUID id, String page, String name, JsonNode state, OffsetDateTime updatedAt) {}

  /** What the console sends to save a view. */
  public record ViewIn(String page, String name, JsonNode state) {}

  private final Jdbi jdbi;

  public ViewResource(Jdbi jdbi) {
    this.jdbi = jdbi;
  }

  /** The caller's views for a page, by name. */
  @GET
  public List<View> list(@QueryParam("page") String page, @Context SecurityContext sc) {
    page(page);
    return jdbi.withHandle(h -> h.createQuery("SELECT id, page, name, state::text AS state_text, updated_at FROM ui_view "
            + "WHERE owner = :o AND page = :p ORDER BY lower(name)")
        .bind("o", who(sc)).bind("p", page).map((rs, ctx) -> view(rs)).list());
  }

  /** Saves a view; the same name on the same page replaces the caller's earlier one. */
  @POST
  @Consumes(MediaType.APPLICATION_JSON)
  public View save(ViewIn in, @Context SecurityContext sc) {
    if (in == null) {
      throw ProblemException.badRequest("bad_view", "A view needs a page, a name and a state.");
    }
    page(in.page());
    String name = in.name() == null ? "" : in.name().trim();
    if (name.isEmpty() || name.length() > MAX_NAME || name.chars().anyMatch(c -> c < 0x20 || c == 0x7f)) {
      throw ProblemException.badRequest("bad_name", "A view's name is 1 to " + MAX_NAME + " characters.");
    }
    String state;
    try {
      state = in.state() == null || !in.state().isObject() ? null : M.writeValueAsString(in.state());
    } catch (java.io.IOException e) {
      state = null;
    }
    if (state == null || state.length() > MAX_STATE) {
      throw ProblemException.badRequest("bad_state", "A view's state is a JSON object of at most 8 KB.");
    }
    String owner = who(sc), json = state;
    return jdbi.inTransaction(h -> {
      int others = h.createQuery("SELECT count(*) FROM ui_view WHERE owner = :o AND page = :p AND name <> :n")
          .bind("o", owner).bind("p", in.page()).bind("n", name).mapTo(Integer.class).one();
      if (others >= MAX_PER_PAGE) {
        throw ProblemException.conflict("too_many_views", "At most " + MAX_PER_PAGE + " views per page: delete one first.");
      }
      return h.createQuery("INSERT INTO ui_view (id, owner, page, name, state) VALUES (:id, :o, :p, :n, CAST(:s AS jsonb)) "
              + "ON CONFLICT (owner, page, name) DO UPDATE SET state = EXCLUDED.state, updated_at = now() "
              + "RETURNING id, page, name, state::text AS state_text, updated_at")
          .bind("id", UUID.randomUUID()).bind("o", owner).bind("p", in.page()).bind("n", name).bind("s", json)
          .map((rs, ctx) -> view(rs)).one();
    });
  }

  /** Deletes one of the caller's views; another user's view is not found. */
  @DELETE
  @Path("/{id}")
  public Response delete(@PathParam("id") UUID id, @Context SecurityContext sc) {
    int gone = jdbi.withHandle(h -> h.createUpdate("DELETE FROM ui_view WHERE id = :id AND owner = :o")
        .bind("id", id).bind("o", who(sc)).execute());
    if (gone == 0) {
      throw ProblemException.notFound("No such view.");
    }
    return Response.noContent().build();
  }

  private static String who(SecurityContext sc) {
    return sc.getUserPrincipal().getName();
  }

  private static void page(String page) {
    if (page == null || !PAGE.matcher(page).matches()) {
      throw ProblemException.badRequest("bad_page", "Not a console page.");
    }
  }

  private static View view(ResultSet rs) throws SQLException {
    try {
      return new View(rs.getObject("id", UUID.class), rs.getString("page"), rs.getString("name"),
          M.readTree(rs.getString("state_text")), rs.getObject("updated_at", OffsetDateTime.class));
    } catch (java.io.IOException e) {
      throw new SQLException("unreadable view state", e);
    }
  }
}
