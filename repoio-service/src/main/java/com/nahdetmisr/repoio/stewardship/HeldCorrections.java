package com.nahdetmisr.repoio.stewardship;

import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.modeling.Catalogue;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import java.util.stream.Collectors;
import org.jdbi.v3.core.Jdbi;

/**
 * The values a steward gives a held record in place of the source's (openspec/changes/held-record-correction). The
 * mastering job uses them until the source sends another value; raw is never changed.
 */
final class HeldCorrections {
  static final int LONGEST = 500;

  private final Jdbi jdbi;

  HeldCorrections(Jdbi jdbi) {
    this.jdbi = jdbi;
  }

  /** The values as they are saved: attributes of the model, none empty. */
  static Map<String, String> checked(Map<String, String> values, List<Catalogue.AttributeDef> model) {
    if (values == null || values.isEmpty()) {
      throw ProblemException.badRequest("values_required", "Give at least one corrected value.");
    }
    Set<String> known = model.stream().map(Catalogue.AttributeDef::name).collect(Collectors.toSet());
    Map<String, String> out = new TreeMap<>();
    values.forEach((attribute, value) -> {
      if (!known.contains(attribute)) {
        throw ProblemException.badRequest("unknown_attribute", "The model has no attribute " + attribute + ".");
      }
      if (value == null || value.isBlank() || value.trim().length() > LONGEST) {
        throw ProblemException.badRequest("bad_value", attribute + ": give a value of 1 to " + LONGEST + " characters.");
      }
      out.put(attribute, value.trim());
    });
    return out;
  }

  /** Saved before the decision that runs the record again; a second correction of an attribute replaces the first. */
  void save(String domain, String sourceKey, Map<String, String> values, String reason, UUID by) {
    jdbi.useTransaction(h -> values.forEach((attribute, value) ->
        h.createUpdate("INSERT INTO held_correction (domain, source_key, attribute, value, reason, actor_id) VALUES (:d, :k, :a, :v, :r, :u) "
                + "ON CONFLICT (domain, source_key, attribute) DO UPDATE SET value = EXCLUDED.value, reason = EXCLUDED.reason, "
                + "actor_id = EXCLUDED.actor_id, at = now(), applied = false, source_value = NULL")
            .bind("d", domain).bind("k", sourceKey).bind("a", attribute).bind("v", value).bind("r", reason).bind("u", by).execute()));
  }
}
