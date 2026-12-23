package com.nahdetmisr.repoio.templates;

import com.fasterxml.jackson.databind.JsonNode;
import com.nahdetmisr.repoio.api.FieldError;
import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.modeling.ModelAttributes;
import com.nahdetmisr.repoio.refdata.RefList;
import com.nahdetmisr.repoio.refdata.RefStore;
import com.nahdetmisr.repoio.refdata.RefValue;
import com.nahdetmisr.repoio.repositories.Repository;
import com.nahdetmisr.repoio.repositories.RepositoryStore;
import com.nahdetmisr.repoio.requests.ChangeRequestService;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/** The rules of templates and of the requests made from them: the checks with the model and the reference data they need. */
public class TemplateService implements ChangeRequestService.TemplateGate {
  private static final Map<String, String> REQUEST_TYPE = Map.of("create", "Create", "change", "Change", "status", "Deactivate");

  /** What the check of a filled form answers. */
  public record Outcome(List<FieldError> errors, List<DuplicateCheck.Match> matches, boolean duplicatesChecked) {}

  private final TemplateStore store;
  private final RepositoryStore repositories;
  private final ModelAttributes attributes;
  private final RefStore refdata;
  private final DuplicateCheck duplicates;

  public TemplateService(TemplateStore store, RepositoryStore repositories, ModelAttributes attributes, RefStore refdata, DuplicateCheck duplicates) {
    this.store = store;
    this.repositories = repositories;
    this.attributes = attributes;
    this.refdata = refdata;
    this.duplicates = duplicates;
  }

  /** The problems of a version, against the model its domain publishes today; having no model is one. */
  List<FieldError> problems(String domain, String type, JsonNode body) {
    ModelView m;
    try {
      m = model(repository(domain));
    } catch (ProblemException e) {
      return List.of(new FieldError("model", e.code(), e.getMessage(), "الدومين ليس له مستودع بنموذج منشور بعد."));
    }
    return TemplateCheck.run(type, body, m, lists(domain, new Layout(body).target()));
  }

  Outcome outcome(TemplateStore.Template t, TemplateStore.Version v, JsonNode payload, JsonNode custom) {
    Repository repo = repository(t.domain());
    ModelView m = model(repo);
    Layout l = new Layout(v.body());
    Map<String, String> values = values(payload, custom);
    List<FieldError> e = RequestCheck.run(t.type(), l, m, values, lists(t.domain(), l.target()));
    boolean look = "create".equals(t.type()) && l.matchCheck();
    return new Outcome(e, look ? duplicates.find(t.domain(), m, l.matchFields(), values) : List.of(), !look || duplicates.available());
  }

  @Override
  public int check(String template, String type, Repository repo, JsonNode payload, JsonNode custom, String notDuplicate) {
    TemplateStore.Template t = store.get(template).orElseThrow(() -> ProblemException.badRequest("unknown_template", "No such template."));
    if (t.published() == null || t.archived()) {
      throw ProblemException.conflict("template_not_published", "The template is not offered for new requests.");
    }
    if (!t.domain().equals(repo.domain()) || !type.equals(REQUEST_TYPE.get(t.type()))) {
      throw ProblemException.badRequest("template_mismatch", "The template is for " + t.domain() + " " + t.type() + " requests.");
    }
    Outcome o = outcome(t, t.published(), payload, custom);
    refuse(o.errors());
    if (!o.matches().isEmpty() && (notDuplicate == null || notDuplicate.isBlank())) {
      throw new ProblemException(409, "possible_duplicate", "This may already exist: "
          + o.matches().stream().map(DuplicateCheck.Match::masterId).collect(Collectors.joining(", ")) + ". Say why it is not a duplicate, or change that record instead.");
    }
    return t.published().version();
  }

  @Override
  public void recheck(String template, int version, Repository repo, JsonNode payload, JsonNode custom) {
    TemplateStore.Template t = store.get(template).orElseThrow();
    Layout l = new Layout(store.version(template, version).orElseThrow().body());
    refuse(RequestCheck.run(t.type(), l, model(repo), values(payload, custom), lists(t.domain(), l.target())));
  }

  private static void refuse(List<FieldError> errors) {
    if (!errors.isEmpty()) {
      throw new ProblemException(400, "invalid_payload", "The request has errors.", errors);
    }
  }

  private Repository repository(String domain) {
    return repositories.list(domain).stream().filter(r -> "active".equals(r.status()) && r.modelId() != null).findFirst()
        .orElseThrow(() -> ProblemException.conflict("no_model", "The domain has no repository with a published model yet."));
  }

  private ModelView model(Repository repo) {
    ModelAttributes.Published p = attributes.ofModel(repo.modelId());
    if (p == null) {
      throw ProblemException.conflict("no_model", "The repository has no published model yet.");
    }
    return ModelView.of(p);
  }

  /** The approved codes of a list for one domain and system; each list is read once per check. */
  private TemplateCheck.Lists lists(String domain, String system) {
    Map<String, Set<String>> read = new HashMap<>();
    return code -> {
      if (!read.containsKey(code)) {
        boolean serves = system != null && refdata.list(code).map(l -> l.scope().contains(new RefList.Scope(domain, system))).orElse(false);
        read.put(code, serves ? refdata.choices(code, system, null, refdata.list(code).orElseThrow().leavesOnly()).stream()
            .map(RefValue::code).collect(Collectors.toSet()) : null);
      }
      return read.get(code);
    };
  }

  /** Model attributes and custom fields in one map, as the layout addresses them. */
  private static Map<String, String> values(JsonNode payload, JsonNode custom) {
    Map<String, String> out = new LinkedHashMap<>();
    if (payload != null) {
      payload.fields().forEachRemaining(f -> out.put(f.getKey(), text(f.getValue())));
    }
    if (custom != null) {
      custom.fields().forEachRemaining(f -> out.put(Layout.CUSTOM + f.getKey(), text(f.getValue())));
    }
    return out;
  }

  private static String text(JsonNode n) {
    return n.isNull() || n.isArray() && n.isEmpty() ? "" : n.isValueNode() ? n.asText() : n.toString();
  }
}
