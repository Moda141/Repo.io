package com.nahdetmisr.repoio.requests;

import com.fasterxml.jackson.databind.JsonNode;
import com.nahdetmisr.repoio.api.FieldError;
import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.auth.Role;
import com.nahdetmisr.repoio.auth.UserPrincipal;
import com.nahdetmisr.repoio.entities.Domains;
import com.nahdetmisr.repoio.entities.EntityValidator;
import com.nahdetmisr.repoio.repositories.Repository;
import com.nahdetmisr.repoio.repositories.RepositoryStore;
import java.time.Clock;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/**
 * The change request flow of M1 (openspec/changes/entity-model-m1):
 * Draft → Submitted → Approved | Rejected, and Draft | Submitted → Withdrawn. Only the requester edits a Draft;
 * a STEWARD approves or rejects; the requester never approves their own request; a rejection needs a comment.
 */
public class ChangeRequestService {
  private static final Set<String> TYPES = Set.of("Create", "Change", "Deactivate");
  private static final Set<String> PRIORITIES = Set.of("Low", "Medium", "High", "Critical");
  private static final int MAX_COMMENT = 2000;

  private final ChangeRequestStore store;
  private final RepositoryStore repositories;
  private final Domains domains;
  private final Clock clock;

  public ChangeRequestService(ChangeRequestStore store, RepositoryStore repositories, Domains domains,
      Clock clock) {
    this.store = store;
    this.repositories = repositories;
    this.domains = domains;
    this.clock = clock;
  }

  public record NewRequest(String type, String repository, String masterId, String priority, JsonNode payload,
      String reason) {}

  public record Update(String priority, JsonNode payload, String reason) {}

  public ChangeRequest create(UserPrincipal me, NewRequest in) {
    if (in == null) {
      throw ProblemException.badRequest("body_required", "Send the request.");
    }
    if (in.type() == null || !TYPES.contains(in.type())) {
      throw ProblemException.badRequest("unknown_type", "type must be Create, Change or Deactivate.");
    }
    Repository repo = repositories.byName(in.repository() == null ? "" : in.repository())
        .orElseThrow(() -> ProblemException.badRequest("unknown_repository", "No such repository."));
    if (!"active".equals(repo.status())) {
      throw ProblemException.conflict("repository_not_active", "The repository is not active.");
    }
    String priority = in.priority() == null ? "Medium" : in.priority();
    checkPriority(priority);
    checkMasterId(in.type(), repo.domain(), in.masterId());
    JsonNode payload = in.payload() == null ? domains.get("customer").validator().mapper().createObjectNode() : in.payload();
    checkPayload(in.type(), repo.domain(), payload, in.reason(), false);
    UUID id = store.insert(new ChangeRequestStore.Insert(in.type(), repo.domain(), repo.id(), in.masterId(),
        payload, blankToNull(in.reason()), priority, me.id()), ZonedDateTime.now(clock).withZoneSameInstant(ZoneOffset.UTC).getYear());
    return store.get(id).orElseThrow();
  }

  public ChangeRequest get(UserPrincipal me, UUID id) {
    ChangeRequest cr = store.get(id).orElseThrow(() -> ProblemException.notFound("No such request."));
    if (!cr.requester().id().equals(me.id()) && !me.has(Role.STEWARD)) {
      throw ProblemException.notFound("No such request.");
    }
    return cr;
  }

  public List<ChangeRequest> list(UserPrincipal me, String domain, String state, boolean mine, boolean waitingForMe) {
    if (domain != null && !RepositoryStore.DOMAINS.contains(domain)) {
      throw ProblemException.badRequest("unknown_domain", "Unknown domain: " + domain);
    }
    if (waitingForMe) {
      if (!me.has(Role.STEWARD)) {
        return List.of();
      }
      return store.list(domain, "Submitted", null, me.id());
    }
    boolean onlyMine = mine || !me.has(Role.STEWARD);
    return store.list(domain, state, onlyMine ? me.id() : null, null);
  }

  public List<HistoryEntry> history(UserPrincipal me, UUID id) {
    get(me, id);
    return store.history(id);
  }

  public ChangeRequest update(UserPrincipal me, UUID id, Integer ifMatch, Update in) {
    ChangeRequest cr = get(me, id);
    int v = precondition(cr, ifMatch);
    if (!cr.requester().id().equals(me.id())) {
      throw ProblemException.forbidden("not_requester", "Only the requester edits a draft.");
    }
    if (!"Draft".equals(cr.state())) {
      throw ProblemException.conflict("not_draft", "Only a draft can be edited; this request is " + cr.state() + ".");
    }
    if (in == null) {
      throw ProblemException.badRequest("body_required", "Send the changes.");
    }
    String priority = in.priority() == null ? cr.priority() : in.priority();
    checkPriority(priority);
    JsonNode payload = in.payload() == null ? cr.payload() : in.payload();
    String reason = in.reason() == null ? cr.reason() : blankToNull(in.reason());
    checkPayload(cr.type(), cr.domain(), payload, reason, false);
    if (!store.update(id, v, payload, reason, priority)) {
      throw stale();
    }
    return store.get(id).orElseThrow();
  }

  public ChangeRequest submit(UserPrincipal me, UUID id, Integer ifMatch, String comment) {
    ChangeRequest cr = get(me, id);
    int v = precondition(cr, ifMatch);
    if (!cr.requester().id().equals(me.id())) {
      throw ProblemException.forbidden("not_requester", "Only the requester submits a request.");
    }
    requireState(cr, "Draft");
    checkPayload(cr.type(), cr.domain(), cr.payload(), cr.reason(), false);
    return move(cr, v, "Draft", "Submitted", me, comment);
  }

  public ChangeRequest withdraw(UserPrincipal me, UUID id, Integer ifMatch, String comment) {
    ChangeRequest cr = get(me, id);
    int v = precondition(cr, ifMatch);
    if (!cr.requester().id().equals(me.id())) {
      throw ProblemException.forbidden("not_requester", "Only the requester withdraws a request.");
    }
    if (!"Draft".equals(cr.state()) && !"Submitted".equals(cr.state())) {
      throw ProblemException.conflict("not_withdrawable", "A " + cr.state() + " request cannot be withdrawn.");
    }
    return move(cr, v, cr.state(), "Withdrawn", me, comment);
  }

  public ChangeRequest approve(UserPrincipal me, UUID id, Integer ifMatch, String comment) {
    ChangeRequest cr = get(me, id);
    int v = precondition(cr, ifMatch);
    decider(me, cr);
    requireState(cr, "Submitted");
    return move(cr, v, "Submitted", "Approved", me, comment);
  }

  public ChangeRequest reject(UserPrincipal me, UUID id, Integer ifMatch, String comment) {
    ChangeRequest cr = get(me, id);
    int v = precondition(cr, ifMatch);
    decider(me, cr);
    requireState(cr, "Submitted");
    if (comment == null || comment.isBlank()) {
      throw new ProblemException(400, "comment_required", "Say why the request is rejected.",
          List.of(new FieldError("$.comment", "required", "A rejection needs a comment.", "الرفض يحتاج إلى تعليق.")));
    }
    return move(cr, v, "Submitted", "Rejected", me, comment);
  }

  private void decider(UserPrincipal me, ChangeRequest cr) {
    if (!me.has(Role.STEWARD)) {
      throw ProblemException.forbidden("not_steward", "Only a data steward approves or rejects.");
    }
    if (cr.requester().id().equals(me.id())) {
      throw ProblemException.forbidden("own_request", "You cannot approve or reject your own request.");
    }
  }

  private ChangeRequest move(ChangeRequest cr, int v, String from, String to, UserPrincipal me, String comment) {
    if (comment != null && comment.length() > MAX_COMMENT) {
      throw ProblemException.badRequest("comment_too_long", "A comment is at most " + MAX_COMMENT + " characters.");
    }
    if (!store.transition(cr.id(), v, from, to, me.id(), blankToNull(comment))) {
      throw stale();
    }
    return store.get(cr.id()).orElseThrow();
  }

  private static void requireState(ChangeRequest cr, String state) {
    if (!state.equals(cr.state())) {
      throw ProblemException.conflict("wrong_state", "The request is " + cr.state() + ", not " + state + ".");
    }
  }

  private static int precondition(ChangeRequest cr, Integer ifMatch) {
    if (ifMatch == null) {
      throw new ProblemException(428, "if_match_required", "Send If-Match with the request's current version.");
    }
    if (ifMatch != cr.version()) {
      throw stale();
    }
    return ifMatch;
  }

  private static ProblemException stale() {
    return new ProblemException(412, "stale_version",
        "The request changed since you loaded it. Reload it and try again.");
  }

  private static void checkPriority(String p) {
    if (!PRIORITIES.contains(p)) {
      throw ProblemException.badRequest("unknown_priority", "priority must be Low, Medium, High or Critical.");
    }
  }

  private void checkMasterId(String type, String domain, String masterId) {
    if ("Create".equals(type)) {
      if (masterId != null) {
        throw ProblemException.badRequest("master_id_not_allowed", "A Create request has no masterId.");
      }
      return;
    }
    if (masterId == null || masterId.isBlank()) {
      throw ProblemException.badRequest("master_id_required", "A " + type + " request names the golden record (masterId).");
    }
    Domains.Domain d = domains.has(domain) ? domains.get(domain) : null;
    if (d != null && !d.masterId().matcher(masterId).matches()) {
      throw ProblemException.badRequest("master_id_format", "A " + domain + " masterId looks like " + d.example() + ".");
    }
  }

  private void checkPayload(String type, String domain, JsonNode payload, String reason, boolean unused) {
    if (!domains.has(domain)) {
      throw ProblemException.badRequest("unknown_domain", "Unknown domain. Domains: " + String.join(", ", Domains.NAMES) + ".");
    }
    EntityValidator validator = domains.get(domain).validator();
    if (payload == null || !payload.isObject()) {
      throw ProblemException.badRequest("payload_object", "payload must be a JSON object.");
    }
    switch (type) {
      case "Create" -> report(validator.validate(payload, false));
      case "Change" -> {
        if (payload.isEmpty()) {
          throw ProblemException.badRequest("payload_empty", "A Change request holds at least one changed field.");
        }
        report(validator.validate(payload, true));
      }
      case "Deactivate" -> {
        if (!payload.isEmpty()) {
          throw ProblemException.badRequest("payload_not_allowed", "A Deactivate request has no payload.");
        }
        if (reason == null || reason.isBlank()) {
          throw ProblemException.badRequest("reason_required", "Say why the record is deactivated.");
        }
      }
      default -> throw ProblemException.badRequest("unknown_type", "Unknown type.");
    }
  }

  private static void report(EntityValidator.Report r) {
    if (!r.valid()) {
      throw new ProblemException(400, "invalid_payload", "The record has errors.", r.errors());
    }
  }

  private static String blankToNull(String s) {
    return s == null || s.isBlank() ? null : s.trim();
  }
}
