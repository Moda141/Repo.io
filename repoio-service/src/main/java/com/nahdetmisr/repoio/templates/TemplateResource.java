package com.nahdetmisr.repoio.templates;

import com.fasterxml.jackson.databind.JsonNode;
import com.nahdetmisr.repoio.api.FieldError;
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
import java.util.List;
import java.util.Set;

/** The template registry (openspec/changes/request-templates): stewards write and review, requesters read what is published. */
@Path("/api/v1/request-templates")
@Produces(MediaType.APPLICATION_JSON)
@PermitAll
public class TemplateResource {
  private static final Set<String> DOMAINS = Set.of("customer", "vendor", "product", "employee"), TYPES = Set.of("create", "change", "status");
  private static final int MAX_BODY = 200_000;

  public record NewTemplate(String domain, String type, JsonNode body) {}

  public record Draft(Integer revision, JsonNode body) {}

  public record Decision(String note) {}

  public record Values(JsonNode payload, JsonNode custom) {}

  /** A template with the history of its versions and, while one is being written, what is wrong with it. */
  public record Detail(TemplateStore.Template template, List<TemplateStore.Version> versions, List<FieldError> problems) {}

  private final TemplateStore store;
  private final TemplateService service;

  public TemplateResource(TemplateStore store, TemplateService service) {
    this.store = store;
    this.service = service;
  }

  @GET
  public List<TemplateStore.Template> list(@Context SecurityContext sc) {
    List<TemplateStore.Template> all = store.list();
    return steward(sc) ? all : all.stream().filter(TemplateResource::offered).map(TemplateResource::forRequester).toList();
  }

  @GET
  @Path("/{id}")
  public Detail get(@PathParam("id") String id, @Context SecurityContext sc) {
    TemplateStore.Template t = template(id);
    if (!steward(sc)) {
      if (!offered(t)) {
        throw ProblemException.notFound("No such template.");
      }
      return new Detail(forRequester(t), List.of(t.published()), List.of());
    }
    return new Detail(t, store.versions(id), t.open() == null ? List.of() : service.problems(t.domain(), t.type(), t.open().body()));
  }

  @POST
  @Consumes(MediaType.APPLICATION_JSON)
  @RolesAllowed(Role.STEWARD_NAME)
  public Response create(NewTemplate in, @Context SecurityContext sc) {
    if (in == null || in.domain() == null || !DOMAINS.contains(in.domain())) {
      throw ProblemException.badRequest("unknown_domain", "A template is for one domain: customer, vendor, product or employee.");
    }
    if (in.type() == null || !TYPES.contains(in.type())) {
      throw ProblemException.badRequest("unknown_type", "A template creates, changes or deactivates records.");
    }
    body(in.body());
    return Response.status(201).entity(get(store.create(in.domain(), in.type(), in.body(), me(sc)), sc)).build();
  }

  /** Opens the next version of a published template. */
  @POST
  @Path("/{id}/draft")
  @RolesAllowed(Role.STEWARD_NAME)
  public Detail open(@PathParam("id") String id, @Context SecurityContext sc) {
    TemplateStore.Template t = template(id);
    if (t.published() == null || t.open() != null) {
      throw ProblemException.conflict("draft_exists", "This template already has a version being written.");
    }
    store.open(t, me(sc));
    return get(id, sc);
  }

  @PUT
  @Path("/{id}/draft")
  @Consumes(MediaType.APPLICATION_JSON)
  @RolesAllowed(Role.STEWARD_NAME)
  public Detail save(@PathParam("id") String id, Draft in, @Context SecurityContext sc) {
    TemplateStore.Version v = open(id, "draft");
    if (in == null || in.revision() == null) {
      throw ProblemException.badRequest("revision_required", "Send the revision you loaded.");
    }
    body(in.body());
    if (!store.save(v, in.revision(), in.body(), me(sc))) {
      throw new ProblemException(412, "stale_version", "Someone else saved this draft since you opened it. Reload it.");
    }
    return get(id, sc);
  }

  @DELETE
  @Path("/{id}/draft")
  @RolesAllowed(Role.STEWARD_NAME)
  public Response discard(@PathParam("id") String id, @Context SecurityContext sc) {
    open(id, "draft");
    store.discard(template(id), me(sc));
    return Response.noContent().build();
  }

  @POST
  @Path("/{id}/submit")
  @RolesAllowed(Role.STEWARD_NAME)
  public Detail submit(@PathParam("id") String id, @Context SecurityContext sc) {
    TemplateStore.Template t = template(id);
    TemplateStore.Version v = open(id, "draft");
    List<FieldError> e = service.problems(t.domain(), t.type(), v.body());
    if (!e.isEmpty()) {
      throw new ProblemException(400, "template_problems", "The template has problems to fix first.", e);
    }
    store.move(v, "draft", "inReview", null, null, me(sc));
    return get(id, sc);
  }

  @POST
  @Path("/{id}/approve")
  @RolesAllowed(Role.STEWARD_NAME)
  public Detail approve(@PathParam("id") String id, @Context SecurityContext sc) {
    store.move(reviewed(id, sc), "inReview", "approved", me(sc), null, me(sc));
    return get(id, sc);
  }

  /** Sends the version back to its author with a reason. */
  @POST
  @Path("/{id}/reject")
  @Consumes(MediaType.APPLICATION_JSON)
  @RolesAllowed(Role.STEWARD_NAME)
  public Detail reject(@PathParam("id") String id, Decision d, @Context SecurityContext sc) {
    TemplateStore.Version v = reviewed(id, sc);
    if (d == null || d.note() == null || d.note().isBlank() || d.note().length() > 500) {
      throw ProblemException.badRequest("note_required", "Say what to change, in at most 500 characters.");
    }
    store.move(v, "inReview", "draft", null, d.note().trim(), me(sc));
    return get(id, sc);
  }

  @POST
  @Path("/{id}/publish")
  @RolesAllowed(Role.STEWARD_NAME)
  public Detail publish(@PathParam("id") String id, @Context SecurityContext sc) {
    TemplateStore.Template t = template(id);
    TemplateStore.Version v = open(id, "approved");
    // the model or a list may have changed since the review
    List<FieldError> e = service.problems(t.domain(), t.type(), v.body());
    if (!e.isEmpty()) {
      throw new ProblemException(400, "template_problems", "The model or a list changed since the review. Send the version back and fix it.", e);
    }
    store.move(v, "approved", "published", null, null, me(sc));
    return get(id, sc);
  }

  /** Takes a template out of the catalog, or puts it back; requests made from it stay. */
  @PUT
  @Path("/{id}/archived")
  @Consumes(MediaType.APPLICATION_JSON)
  @RolesAllowed(Role.STEWARD_NAME)
  public Detail archive(@PathParam("id") String id, Boolean archived, @Context SecurityContext sc) {
    if (archived == null || template(id).published() == null) {
      throw ProblemException.badRequest("not_published", "Only a published template is archived or restored.");
    }
    store.archive(id, archived, me(sc));
    return get(id, sc);
  }

  /** A filled form against the published version, or (draft) a steward's test of the version being written: nothing is created. */
  @POST
  @Path("/{id}/check")
  @Consumes(MediaType.APPLICATION_JSON)
  public TemplateService.Outcome check(@PathParam("id") String id, @QueryParam("draft") boolean draft, Values in, @Context SecurityContext sc) {
    TemplateStore.Template t = template(id);
    boolean test = draft && steward(sc) && t.open() != null;
    if (draft != test || !test && !offered(t)) {
      throw ProblemException.notFound("No such template.");
    }
    return service.outcome(t, test ? t.open() : t.published(), in == null ? null : in.payload(), in == null ? null : in.custom());
  }

  private TemplateStore.Version reviewed(String id, SecurityContext sc) {
    TemplateStore.Version v = open(id, "inReview");
    if (v.author().equals(me(sc))) {
      throw ProblemException.forbidden("own_template", "Another steward reviews what you wrote.");
    }
    return v;
  }

  private TemplateStore.Version open(String id, String status) {
    TemplateStore.Version v = template(id).open();
    if (v == null || !v.status().equals(status)) {
      throw TemplateStore.wrongState();
    }
    return v;
  }

  private TemplateStore.Template template(String id) {
    return store.get(id).orElseThrow(() -> ProblemException.notFound("No such template."));
  }

  private static void body(JsonNode b) {
    if (b == null || !b.isObject() || !b.path("sections").isArray() || b.toString().length() > MAX_BODY) {
      throw ProblemException.badRequest("bad_body", "Send the template's body with its sections.");
    }
  }

  private static boolean offered(TemplateStore.Template t) {
    return t.published() != null && !t.archived();
  }

  private static TemplateStore.Template forRequester(TemplateStore.Template t) {
    return new TemplateStore.Template(t.id(), t.domain(), t.type(), false, t.published(), null, 0, 0);
  }

  private static boolean steward(SecurityContext sc) {
    return ((UserPrincipal) sc.getUserPrincipal()).has(Role.STEWARD);
  }

  private static String me(SecurityContext sc) {
    return sc.getUserPrincipal().getName();
  }
}
