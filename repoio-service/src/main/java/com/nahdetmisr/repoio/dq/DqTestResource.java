package com.nahdetmisr.repoio.dq;

import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.auth.Role;
import com.nahdetmisr.repoio.entities.Domains;
import com.nahdetmisr.repoio.modeling.ModelAttributes;
import com.nahdetmisr.repoio.refdata.RefStore;
import com.nahdetmisr.repoio.system.SystemSettings;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.core.SecurityContext;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Predicate;

/** Data quality tests (openspec/changes/data-quality-tests-m3): Data Stewards write them, and another approves what can hold records. */
@Path("/api/v1/dq")
@Produces(MediaType.APPLICATION_JSON)
@RolesAllowed(Role.STEWARD_NAME)
public class DqTestResource {
  /** The target and the check stay as created; revision: of the open version loaded, null when there was none; submit false: a draft. */
  public record Input(Integer revision, String domain, String level, String source, String column, String check, String nameAr, String nameEn,
      Map<String, Object> params, BigDecimal threshold, String severity, String reason, boolean submit) {}

  public record Decision(Integer revision, String note) {}

  public record Run(List<Long> tests) {}

  public record Tests(SystemSettings.DataQuality settings, List<DqTestStore.Test> tests) {}

  private final DqTestStore store;
  private final DqRecords records;
  private final ModelAttributes models;
  private final RefStore lists;
  private final SystemSettings settings;

  public DqTestResource(DqTestStore store, DqRecords records, ModelAttributes models, RefStore lists, SystemSettings settings) {
    this.store = store;
    this.records = records;
    this.models = models;
    this.lists = lists;
    this.settings = settings;
  }

  @GET
  @Path("/tests")
  @RolesAllowed({Role.STEWARD_NAME, Role.ADMIN_NAME})
  public Tests list() {
    return new Tests(settings.dataQuality(), store.all());
  }

  @GET
  @Path("/tests/{id}")
  @RolesAllowed({Role.STEWARD_NAME, Role.ADMIN_NAME})
  public DqTestStore.Test get(@PathParam("id") long id) {
    return one(id);
  }

  @POST
  @Path("/tests")
  @Consumes(MediaType.APPLICATION_JSON)
  public Response create(Input in, @Context SecurityContext sc) {
    DqTestStore.Target t = target(in);
    DqTestStore.Content c = content(t, in);
    return Response.status(201).entity(one(store.create(t, c, status(t, c, in.submit()), me(sc)))).build();
  }

  @PUT
  @Path("/tests/{id}")
  @Consumes(MediaType.APPLICATION_JSON)
  public DqTestStore.Test save(@PathParam("id") long id, Input in, @Context SecurityContext sc) {
    DqTestStore.Test t = one(id);
    if (in == null) {
      throw DqDefinition.bad("Send the test.");
    }
    if (t.open() != null && !t.open().author().equals(me(sc))) {
      throw ProblemException.conflict("not_author", "Another Data Steward is writing the next version of this test.");
    }
    DqTestStore.Target g = targetOf(t);
    DqTestStore.Content c = content(g, in);
    store.save(t, in.revision(), c, status(g, c, in.submit()), me(sc));
    return one(id);
  }

  @POST
  @Path("/tests/{id}/approve")
  @Consumes(MediaType.APPLICATION_JSON)
  public DqTestStore.Test approve(@PathParam("id") long id, Decision in, @Context SecurityContext sc) {
    return decide(id, in, true, sc);
  }

  @POST
  @Path("/tests/{id}/reject")
  @Consumes(MediaType.APPLICATION_JSON)
  public DqTestStore.Test reject(@PathParam("id") long id, Decision in, @Context SecurityContext sc) {
    return decide(id, in, false, sc);
  }

  @POST
  @Path("/tests/{id}/pause")
  public DqTestStore.Test pause(@PathParam("id") long id, @Context SecurityContext sc) {
    return pause(id, true, sc);
  }

  @POST
  @Path("/tests/{id}/resume")
  public DqTestStore.Test resume(@PathParam("id") long id, @Context SecurityContext sc) {
    return pause(id, false, sc);
  }

  /** Removes a test that never ran; of a live test, only the version being written. */
  @DELETE
  @Path("/tests/{id}")
  public Response discard(@PathParam("id") long id, @Context SecurityContext sc) {
    DqTestStore.Test t = one(id);
    if (t.open() == null) {
      throw ProblemException.conflict("live_test", "A test that ran is not deleted: pause it.");
    }
    if ("inReview".equals(t.open().status()) && !t.open().author().equals(me(sc))) {
      throw ProblemException.conflict("not_author", "Send it back instead: its author decides what happens to it.");
    }
    store.discard(t, me(sc));
    return Response.noContent().build();
  }

  /** The records that failed the last run, as they are now, and how many the test holds. */
  @GET
  @Path("/tests/{id}/failing")
  public DqRecords.Failures failing(@PathParam("id") long id) {
    DqTestStore.Test t = one(id);
    if (DqDefinition.TABLE.contains(t.check())) {
      return new DqRecords.Failures(0, List.of());
    }
    return records.failing(t, store.failingKeys(id).orElse(List.of()));
  }

  /** Tries a test that need not be saved on a sample of records. */
  @POST
  @Path("/tests/preview")
  @Consumes(MediaType.APPLICATION_JSON)
  public DqRecords.Preview preview(Input in) {
    DqTestStore.Target t = target(in);
    if (DqDefinition.TABLE.contains(t.check())) {
      throw ProblemException.badRequest("whole_table", "A check on the whole table is measured by a run, not on a sample.");
    }
    return records.preview(t, DqDefinition.params(t.check(), in.params(), column(t), this::hasValues), settings.dataQuality().previewSample());
  }

  /** Queues a run; the results come with it. */
  @POST
  @Path("/runs")
  @Consumes(MediaType.APPLICATION_JSON)
  public Response run(Run in, @Context SecurityContext sc) {
    if (in == null || in.tests() == null || in.tests().isEmpty() || in.tests().size() > 500) {
      throw DqDefinition.bad("Choose the tests to run.");
    }
    Map<String, List<Long>> by = new LinkedHashMap<>();
    Map<Long, DqTestStore.Test> all = new LinkedHashMap<>();
    store.all().forEach(t -> all.put(t.id(), t));
    for (Long id : in.tests()) {
      DqTestStore.Test t = id == null ? null : all.get(id);
      if (t == null) {
        throw ProblemException.notFound("No such test.");
      }
      if (t.live() == null || t.paused()) {
        throw ProblemException.conflict("not_active", "Only an active test runs.");
      }
      by.computeIfAbsent(t.domain(), k -> new ArrayList<>()).add(id);
    }
    by.forEach((d, ids) -> store.run(d, ids, me(sc)));
    return Response.status(202).build();
  }

  private DqTestStore.Test decide(long id, Decision in, boolean approve, SecurityContext sc) {
    DqTestStore.Test t = one(id);
    if (t.open() == null || !"inReview".equals(t.open().status())) {
      throw ProblemException.conflict("not_in_review", "This test does not wait for approval.");
    }
    if (t.open().author().equals(me(sc))) {
      throw new ProblemException(403, "own_work", "Another Data Steward approves a test you wrote.");
    }
    if (in == null || in.revision() == null) {
      throw ProblemException.badRequest("revision_required", "Send the revision you loaded.");
    }
    String note = in.note() == null || in.note().isBlank() ? null : in.note().trim();
    if (!approve && note == null || note != null && note.length() > 500) {
      throw ProblemException.badRequest("note_required", "Say in a line why it goes back (500 characters at most).");
    }
    if (approve) {  // the model or the list may have changed since it was sent
      DqDefinition.params(t.check(), t.open().params(), column(targetOf(t)), this::hasValues);
    }
    store.decide(t, in.revision(), approve, note, me(sc));
    return one(id);
  }

  private DqTestStore.Test pause(long id, boolean paused, SecurityContext sc) {
    if (one(id).live() == null) {
      throw ProblemException.conflict("not_active", "Only a test that runs is paused.");
    }
    store.pause(id, paused, me(sc));
    return one(id);
  }

  private DqTestStore.Target target(Input in) {
    if (in == null || in.domain() == null || !Domains.NAMES.contains(in.domain()) || in.check() == null || !DqDefinition.CHECKS.contains(in.check())) {
      throw DqDefinition.bad("Choose a domain and a check.");
    }
    boolean source = "source".equals(in.level());
    if (!source && !"repository".equals(in.level()) || source && (in.source() == null || !store.sourceField(in.domain(), in.source(), ""))) {
      throw DqDefinition.bad("Choose the repository, or a source table that has records.");
    }
    String col = in.column() == null ? "" : in.column().trim();
    DqTestStore.Target t = new DqTestStore.Target(in.domain(), in.level(), source ? in.source() : null, col, in.check());
    if (DqDefinition.TABLE.contains(in.check()) ? !col.isEmpty() : !column(t).test(col)) {
      throw DqDefinition.bad("Choose a column of the table; a check on the whole table has none.");
    }
    if (!source && models.published(in.domain()).isEmpty()) {
      throw DqDefinition.bad("Publish the repository's model first.");
    }
    return t;
  }

  private static DqTestStore.Target targetOf(DqTestStore.Test t) {
    return new DqTestStore.Target(t.domain(), t.level(), t.source(), t.column(), t.check());
  }

  private Predicate<String> column(DqTestStore.Target t) {
    return c -> !c.isEmpty() && ("source".equals(t.level()) ? store.sourceField(t.domain(), t.source(), c)
        : models.published(t.domain()).stream().anyMatch(a -> a.name().equals(c)));
  }

  private boolean hasValues(String list) {
    return !list.isEmpty() && !lists.activeCodes(list).isEmpty();
  }

  private DqTestStore.Content content(DqTestStore.Target t, Input in) {
    String ar = name(in.nameAr()), en = name(in.nameEn());
    if (ar.isEmpty() || en.isEmpty()) {
      throw DqDefinition.bad("Name the test in Arabic and English (120 characters at most).");
    }
    DqDefinition.severity(t.level(), t.check(), in.severity());
    BigDecimal th = DqDefinition.threshold(t.check(), in.threshold());
    String reason = in.reason() == null || in.reason().isBlank() ? null : in.reason().trim();
    if (reason != null && reason.length() > 500 || reason == null && in.submit() && DqDefinition.below(th, platform(t))) {
      throw ProblemException.badRequest("reason_required", "Say why the threshold is below the platform's (500 characters at most).");
    }
    return new DqTestStore.Content(ar, en, DqDefinition.params(t.check(), in.params(), column(t), this::hasValues), th, in.severity(), reason);
  }

  private String status(DqTestStore.Target t, DqTestStore.Content c, boolean submit) {
    return !submit ? "draft" : DqDefinition.approval(settings.dataQuality().approvalFor(), c.severity(), c.threshold(), platform(t)) != null ? "inReview" : "approved";
  }

  private double platform(DqTestStore.Target t) {
    SystemSettings.DataQuality q = settings.dataQuality();
    return "source".equals(t.level()) ? q.sourceThreshold() : q.repositoryThreshold();
  }

  private DqTestStore.Test one(long id) {
    return store.get(id).orElseThrow(() -> ProblemException.notFound("No such test."));
  }

  private static String name(String s) {
    String t = s == null ? "" : s.trim();
    if (t.length() > 120) {
      throw DqDefinition.bad("Name the test in Arabic and English (120 characters at most).");
    }
    return t;
  }

  private static String me(SecurityContext sc) {
    return sc.getUserPrincipal().getName();
  }
}
