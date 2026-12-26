package io.repoio.golden;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.repoio.api.ProblemException;
import io.repoio.auth.Role;
import io.repoio.auth.UserPrincipal;
import io.repoio.entities.Domains;
import jakarta.ws.rs.DefaultValue;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.SecurityContext;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Masking of golden record values for the caller (ADR-0022, ADR-0028): restricted values masked for everyone,
 * confidential and personal ones without the STEWARD or ADMIN role; and a record row as the API answers it (split from
 * GoldenRecordResource, CLAUDE.md rule 18).
 */
public final class GoldenMasking {
  private static final ObjectMapper M = new ObjectMapper();

  private GoldenMasking() {}

  static ObjectNode record(Domains.Domain d, ObjectNode row, UserPrincipal me) {
    boolean privileged = me.has(Role.STEWARD) || me.has(Role.ADMIN);
    ObjectNode c = M.createObjectNode();
    List<String> names = new ArrayList<>();
    row.fieldNames().forEachRemaining(names::add);
    for (String n : names) {
      Domains.Field f = d.byColumn(n);
      JsonNode v = f == null ? row.get(n) : mask(row.get(n), f.classification(), f.mask(), privileged);
      if (f != null && f.parent() != null) {
        c.withObjectProperty(f.parent()).set(f.json(), v);
      } else {
        c.set(f == null ? Domains.camel(n) : f.json(), v);
      }
    }
    c.put("masked", !privileged);
    return c;
  }

  /** Whether a caller sees the values of this classification as they are: only then may they also search by them. */
  static boolean readable(String classification, boolean privileged) {
    return classification == null || "none".equals(classification) || privileged && !"restricted".equals(classification);
  }

  static JsonNode mask(JsonNode v, String classification, boolean privileged) {
    return mask(v, classification, null, privileged);
  }

  /** rule: full, phone, email or last4; null is the classification's default (restricted: last4, otherwise phone). */
  static JsonNode mask(JsonNode v, String classification, String rule, boolean privileged) {
    if (v == null || v.isNull() || readable(classification, privileged)) {
      return v;
    }
    boolean restricted = "restricted".equals(classification);
    if (v.isTextual()) {
      return M.getNodeFactory().textNode(maskText(v.asText(), rule != null ? rule : restricted ? "last4" : "phone"));
    }
    if (v.isArray()) {
      ArrayNode out = M.createArrayNode();
      v.forEach(e -> out.add(mask(e, classification, rule, privileged)));
      return out;
    }
    if (v.isObject()) {
      ObjectNode out = M.createObjectNode();
      v.fields().forEachRemaining(e -> out.set(e.getKey(), mask(e.getValue(), classification, rule, privileged)));
      return out;
    }
    return M.getNodeFactory().textNode("••••");
  }

  /** A value masked for the caller, for pages outside the golden record API (the quarantine detail). */
  public static JsonNode maskValue(JsonNode v, String classification, String rule, boolean privileged) {
    return mask(v, classification, rule, privileged);
  }

  public static String maskText(String s, String rule) {
    switch (rule) {
      // a short value would be shown whole or nearly so: at least four characters stay hidden, or all of it is
      case "last4":
        return s.length() < 8 ? "••••" : "•".repeat(s.length() - 4) + s.substring(s.length() - 4);
      case "phone":
        return s.length() < 10 ? "••••" : s.substring(0, 3) + "•".repeat(s.length() - 6) + s.substring(s.length() - 3);
      case "email":
        int at = s.indexOf('@');
        return at > 0 ? s.charAt(0) + "•••" + s.substring(at) : "••••••";
      default:
        return "••••••••";
    }
  }

  static ObjectNode camel(ObjectNode row) {
    ObjectNode c = M.createObjectNode();
    row.fields().forEachRemaining(e -> c.set(Domains.camel(e.getKey()), e.getValue()));
    return c;
  }

  /** One entry of the change log as the caller may see it; its field under the name the API uses. */
  public static ObjectNode maskChange(Domains.Domain d, ObjectNode change, UserPrincipal me) {
    String column = change.path("field").asText();
    Domains.Field f = d.byColumn(column);
    String cls = f == null ? null : f.classification();
    boolean privileged = me.has(Role.STEWARD) || me.has(Role.ADMIN);
    if ("restricted".equals(cls) || (cls != null && !privileged)) {
      change.put("oldValue", change.path("oldValue").isNull() ? null : "••••");
      change.put("newValue", change.path("newValue").isNull() ? null : "••••");
    }
    change.put("field", f == null ? Domains.camel(column) : f.json());
    return change;
  }
}
