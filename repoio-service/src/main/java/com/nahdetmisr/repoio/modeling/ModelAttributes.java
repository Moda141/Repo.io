package com.nahdetmisr.repoio.modeling;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.nahdetmisr.repoio.entities.Domains;
import com.nahdetmisr.repoio.golden.GoldenStore;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.jdbi.v3.core.Jdbi;

/**
 * The published attributes of a domain's receiving repository, as the reading side needs them
 * (openspec/changes/repository-attributes, ADR-0028): golden-record and stewardship reads mask by the sensitivity the
 * repository's owner set, and the repository's contract (its JSON Schema) comes from its model.
 */
public class ModelAttributes {
  private static final ObjectMapper M = new ObjectMapper();
  private static final long COLUMNS_TTL_MS = 30_000;

  private final Jdbi jdbi;
  private final Catalogue catalogue;
  private final Domains domains;
  private final GoldenStore store;
  private final Map<String, Map.Entry<Long, Set<String>>> columns = new ConcurrentHashMap<>();

  public ModelAttributes(Jdbi jdbi, Catalogue catalogue, Domains domains, GoldenStore store) {
    this.jdbi = jdbi;
    this.catalogue = catalogue;
    this.domains = domains;
    this.store = store;
  }

  public Catalogue catalogue() {
    return catalogue;
  }

  /** The attributes of the domain's published model; empty while none is published. */
  public List<Catalogue.AttributeDef> published(String domain) {
    String json = jdbi.withHandle(h -> h.createQuery("SELECT m.attributes::text FROM repository r JOIN data_model m ON m.id = r.model_id "
        + "WHERE r.domain = :d AND m.status = 'published' AND r.status <> 'archived' LIMIT 1").bind("d", domain)
        .mapTo(String.class).findOne().orElse(null));
    return json == null ? List.of() : catalogue.defs(domain, Catalogue.parse(json));
  }

  /** The published model of a repository: its attributes and required attribute names, or null. */
  public Published ofModel(UUID modelId) {
    if (modelId == null) {
      return null;
    }
    return jdbi.withHandle(h -> h.createQuery("SELECT domain, attributes::text, required::text, version FROM data_model "
        + "WHERE id = :id AND status = 'published'").bind("id", modelId)
        .map((rs, ctx) -> new Published(rs.getString(1), catalogue.defs(rs.getString(1), Catalogue.parse(rs.getString(2))),
            Catalogue.parse(rs.getString(3)).stream().map(Catalogue.AttributeDef::name).toList(), rs.getInt(4)))
        .findOne().orElse(null));
  }

  public record Published(String domain, List<Catalogue.AttributeDef> attributes, List<String> required, int version) {}

  /**
   * The domain as golden reads see it: the contract's columns, then the model's own attributes that the golden table
   * already has (the mastering job adds them on publish), each with the sensitivity and masking rule of the model.
   */
  public Domains.Domain golden(String domain) {
    Domains.Domain d = domains.get(domain);
    List<Catalogue.AttributeDef> defs = published(domain);
    if (defs.isEmpty()) {
      return d;
    }
    Set<String> table = tableColumns(d.name());
    Map<String, Catalogue.AttributeDef> by = new LinkedHashMap<>();
    defs.forEach(a -> by.put(a.name(), a));
    List<Domains.Field> fields = new ArrayList<>();
    for (Domains.Field f : d.fields()) {
      Catalogue.AttributeDef a = by.get(f.column());
      fields.add(a == null ? f : new Domains.Field(f.json(), f.column(), f.parent(), level(a), f.array(), a.mask()));
    }
    for (Catalogue.AttributeDef a : defs) {
      if (d.byColumn(a.name()) == null && table.contains(a.name())) {
        fields.add(new Domains.Field(a.name(), a.name(), null, level(a), false, a.mask()));
      }
    }
    String name = Catalogue.nameAttribute(defs);
    String nameColumn = name != null && (d.byColumn(name) != null || table.contains(name)) ? name : d.nameColumn();
    return new Domains.Domain(d.name(), d.prefix(), d.masterId(), d.validator(), List.copyOf(fields), nameColumn, d.resolved());
  }

  private static String level(Catalogue.AttributeDef a) {
    return "none".equals(a.sensitivity()) ? null : a.sensitivity();
  }

  /** Columns of golden.<domain> (cached briefly; empty when Trino is not configured). */
  private Set<String> tableColumns(String domain) {
    Map.Entry<Long, Set<String>> c = columns.get(domain);
    if (c != null && System.currentTimeMillis() - c.getKey() < COLUMNS_TTL_MS) {
      return c.getValue();
    }
    Set<String> out = new HashSet<>();
    if (store.configured()) {
      try {
        store.query("SELECT column_name FROM information_schema.columns WHERE table_schema = 'golden' AND table_name = ?", domain)
            .forEach(r -> out.add(r.path("column_name").asText()));
      } catch (RuntimeException e) {
        return Set.of(); // the table is not there yet: only contract columns are read
      }
    }
    columns.put(domain, Map.entry(System.currentTimeMillis(), Set.copyOf(out)));
    return out;
  }

  /** The repository's contract: a JSON Schema of its published model, with x-classification per attribute. */
  public static ObjectNode schema(String repository, Published p) {
    ObjectNode s = M.createObjectNode();
    s.put("$schema", "https://json-schema.org/draft/2020-12/schema");
    s.put("title", repository);
    s.put("type", "object");
    s.put("x-repoio-domain", p.domain());
    s.put("x-repoio-model-version", p.version());
    ObjectNode props = s.putObject("properties");
    for (Catalogue.AttributeDef a : p.attributes()) {
      ObjectNode f = props.putObject(a.name());
      f.put("type", "string"); // the lake stores every attribute as text, standardised by its type
      if ("email".equals(a.type())) {
        f.put("format", "email");
      } else if ("date".equals(a.type())) {
        f.put("format", "date");
      }
      if (a.en() != null) {
        f.put("title", a.en());
      }
      if (a.ar() != null) {
        f.put("x-title-ar", a.ar());
      }
      f.put("x-repoio-type", a.type());
      f.put("x-classification", a.sensitivity());
      f.put("x-masking", a.mask());
    }
    ArrayNode req = s.putArray("required");
    Set<String> seen = new HashSet<>();
    String name = Catalogue.nameAttribute(p.attributes());
    if (name != null && seen.add(name)) {
      req.add(name);
    }
    p.required().stream().filter(seen::add).forEach(req::add);
    s.put("additionalProperties", false);
    return s;
  }
}
