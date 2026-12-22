package com.nahdetmisr.repoio.refdata;

import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.api.Spreadsheets;
import com.nahdetmisr.repoio.auth.Role;
import jakarta.annotation.security.PermitAll;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.DefaultValue;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.HeaderParam;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.HttpHeaders;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.core.SecurityContext;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * Reference data (ADR-0017, openspec/changes/reference-data): lists filled from their Excel template, decided by their
 * owner, and read by forms for one system at a time.
 */
@Path("/api/v1/refdata/lists")
@Produces(MediaType.APPLICATION_JSON)
@PermitAll
public class RefDataResource {
  static final String XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  private static final Set<String> DOMAINS = Set.of("customer", "vendor", "product", "employee"), KINDS = Set.of("flat", "parent", "levels");

  /** What a steward sends to create a list; its creator owns it. */
  public record NewList(String nameAr, String nameEn, String kind, String parentList, List<RefList.Level> levels, boolean leavesOnly,
      List<RefList.Scope> scope, String backup) {}

  public record Detail(RefList list, List<RefValue> values, List<RefStore.Change> proposed, List<RefList.Batch> history) {}

  public record Report(boolean committed, int added, int changed, int unchanged, int rejected, List<RefCheck.Row> rows) {}

  public record Decision(String note) {}

  private final RefStore store;

  public RefDataResource(RefStore store) {
    this.store = store;
  }

  @GET
  public List<RefList> lists(@QueryParam("domain") String domain, @QueryParam("system") String system) {
    return store.lists(blank(domain), blank(system));
  }

  /** A list for the people who keep it: every value, what is proposed and what was decided. */
  @GET
  @Path("/{code}")
  @RolesAllowed({Role.STEWARD_NAME, Role.ADMIN_NAME})
  public Detail one(@PathParam("code") String code) {
    RefList l = list(code);
    return new Detail(l, List.copyOf(store.values(code).values()), l.open() == null ? List.of() : store.changes(l.open().id()), store.history(code));
  }

  /** The choices of a form's field. A list is never sent without its system (CLAUDE rule 14). */
  @GET
  @Path("/{code}/values")
  public List<RefValue> values(@PathParam("code") String code, @QueryParam("domain") String domain, @QueryParam("system") String system,
      @QueryParam("parent") String parent, @QueryParam("leavesOnly") @DefaultValue("false") boolean leavesOnly) {
    if (blank(domain) == null || blank(system) == null) {
      throw ProblemException.badRequest("system_required", "Name the domain and the system the values are for.");
    }
    RefList l = list(code);
    if (!l.scope().contains(new RefList.Scope(domain, system))) {
      throw ProblemException.notFound("The list does not serve " + domain + " in " + system + ".");
    }
    return store.choices(code, system, blank(parent), leavesOnly || l.leavesOnly());
  }

  @POST
  @Consumes(MediaType.APPLICATION_JSON)
  @RolesAllowed(Role.STEWARD_NAME)
  public Response create(NewList n, @Context SecurityContext sc) {
    String me = sc.getUserPrincipal().getName();
    if (n == null || blank(n.nameAr()) == null || blank(n.nameEn()) == null || n.nameAr().length() > 120 || n.nameEn().length() > 120) {
      throw ProblemException.badRequest("names_required", "Give the list a name in Arabic and in English, at most 120 characters.");
    }
    if (n.kind() == null || !KINDS.contains(n.kind())) {
      throw ProblemException.badRequest("bad_kind", "A list is flat, under a parent list, or has levels.");
    }
    if (n.scope() == null || n.scope().isEmpty() || n.scope().stream().anyMatch(s -> s.domain() == null || !DOMAINS.contains(s.domain())
        || s.system() == null || !s.system().matches("[a-z][a-z0-9_]{1,19}"))) {
      throw ProblemException.badRequest("bad_scope", "Choose at least one domain and system.");
    }
    boolean tree = "levels".equals(n.kind()), under = "parent".equals(n.kind());
    if (tree && (n.levels() == null || n.levels().size() < 2 || n.levels().size() > 5
        || n.levels().stream().anyMatch(x -> blank(x.ar()) == null || blank(x.en()) == null))) {
      throw ProblemException.badRequest("bad_levels", "Name 2 to 5 levels, in Arabic and in English.");
    }
    if (under && (n.parentList() == null || store.list(n.parentList()).isEmpty())) {
      throw ProblemException.badRequest("bad_parent_list", "Choose the parent list.");
    }
    if (me.equals(n.backup()) || !store.isSteward(n.backup())) {
      throw ProblemException.badRequest("bad_backup", "Choose another data steward as the backup approver.");
    }
    String code = store.create(new NewList(n.nameAr().trim(), n.nameEn().trim(), n.kind(), under ? n.parentList() : null,
        tree ? n.levels() : List.of(), tree && n.leavesOnly(), n.scope(), n.backup()), me);
    return Response.status(201).entity(list(code)).build();
  }

  @DELETE
  @Path("/{code}")
  @RolesAllowed(Role.STEWARD_NAME)
  public Response delete(@PathParam("code") String code, @Context SecurityContext sc) {
    if (!list(code).owner().equals(sc.getUserPrincipal().getName())) {
      throw ProblemException.forbidden("owner_only", "Only the list's owner deletes it.");
    }
    store.delete(code, sc.getUserPrincipal().getName());
    return Response.noContent().build();
  }

  @GET
  @Path("/{code}/template.xlsx")
  @Produces(XLSX)
  @RolesAllowed({Role.STEWARD_NAME, Role.ADMIN_NAME})
  public Response template(@PathParam("code") String code) {
    RefList l = list(code);
    byte[] file = RefSheet.write(l, store.values(code).values().stream().filter(v -> !v.retired()).toList());
    return Response.ok(file, XLSX).header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + code + ".xlsx\"").build();
  }

  /** Checks a file row by row; with commit the accepted rows wait for approval as one batch. */
  @POST
  @Path("/{code}/upload")
  @Consumes({XLSX, "text/csv", MediaType.APPLICATION_OCTET_STREAM})
  @RolesAllowed(Role.STEWARD_NAME)
  public Report upload(@PathParam("code") String code, byte[] body, @HeaderParam(HttpHeaders.CONTENT_TYPE) String type,
      @QueryParam("commit") @DefaultValue("false") boolean commit, @QueryParam("file") String file, @Context SecurityContext sc) {
    if (body == null || body.length == 0) {
      throw ProblemException.badRequest("empty_file", "Upload the list's template as Excel (.xlsx) or CSV.");
    }
    RefList l = list(code);
    boolean excel = type != null && type.startsWith(XLSX) || body.length > 1 && body[0] == 'P' && body[1] == 'K';
    List<RefCheck.Row> rows = RefCheck.run(l, store.values(code), l.parentList() == null ? Set.of() : store.activeCodes(l.parentList()),
        RefSheet.read(l, excel ? Spreadsheets.readXlsx(body) : Spreadsheets.readCsv(body)));
    Map<RefValue, String> changes = new LinkedHashMap<>();
    rows.stream().filter(r -> r.status().equals("new") || r.status().equals("changed")).forEach(r -> changes.put(r.value(), r.status()));
    boolean send = commit && !changes.isEmpty();
    if (send) {
      String name = blank(file);
      store.propose(code, "upload", name == null ? null : name.substring(0, Math.min(200, name.length())), sc.getUserPrincipal().getName(), changes);
    }
    return new Report(send, count(rows, "new"), count(rows, "changed"), count(rows, "unchanged"), count(rows, "rejected"), rows);
  }

  @POST
  @Path("/{code}/values/{value}/retire")
  @RolesAllowed(Role.STEWARD_NAME)
  public RefList retire(@PathParam("code") String code, @PathParam("value") String value, @Context SecurityContext sc) {
    list(code);
    RefValue v = store.values(code).get(value);
    if (v == null || v.retired()) {
      throw ProblemException.notFound("No such active value.");
    }
    int under = store.childrenOf(code, value);
    if (under > 0) {
      throw ProblemException.conflict("has_children", value + " has " + under + " active values under it: move or retire them first.");
    }
    store.propose(code, "retire", null, sc.getUserPrincipal().getName(), Map.of(v, "retire"));
    return list(code);
  }

  @POST
  @Path("/{code}/batches/{id}/approve")
  @Consumes(MediaType.APPLICATION_JSON)
  @RolesAllowed(Role.STEWARD_NAME)
  public RefList approve(@PathParam("code") String code, @PathParam("id") UUID id, Decision d, @Context SecurityContext sc) {
    return decide(code, id, true, d, sc);
  }

  @POST
  @Path("/{code}/batches/{id}/reject")
  @Consumes(MediaType.APPLICATION_JSON)
  @RolesAllowed(Role.STEWARD_NAME)
  public RefList reject(@PathParam("code") String code, @PathParam("id") UUID id, Decision d, @Context SecurityContext sc) {
    if (d == null || blank(d.note()) == null) {
      throw ProblemException.badRequest("note_required", "Say why the changes are rejected.");
    }
    return decide(code, id, false, d, sc);
  }

  private RefList decide(String code, UUID id, boolean approve, Decision d, SecurityContext sc) {
    RefList l = list(code);
    String me = sc.getUserPrincipal().getName(), note = d == null ? null : blank(d.note());
    if (l.open() == null || !l.open().id().equals(id)) {
      throw ProblemException.conflict("already_decided", "This batch is already decided.");
    }
    // the owner decides; what the owner proposed goes to the backup; nobody decides their own
    String who = l.open().proposedBy().equals(l.owner()) ? l.backup() : l.owner();
    if (!me.equals(who)) {
      throw ProblemException.forbidden("not_the_approver", "These changes are decided by " + who + ".");
    }
    store.decide(l, id, approve, me, note == null ? null : note.substring(0, Math.min(500, note.length())));
    return list(code);
  }

  private RefList list(String code) {
    return store.list(code).orElseThrow(() -> ProblemException.notFound("No such list."));
  }

  private static int count(List<RefCheck.Row> rows, String status) {
    return (int) rows.stream().filter(r -> r.status().equals(status)).count();
  }

  private static String blank(String s) {
    return s == null || s.isBlank() ? null : s.trim();
  }
}
