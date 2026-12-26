package io.repoio.stewardship;

import com.fasterxml.jackson.databind.JsonNode;
import io.repoio.entities.Domains;
import io.repoio.golden.GoldenMasking;
import java.util.List;

/**
 * The name of a held record as stewards and administrators, the only readers, may see it and search by it: a name the model
 * calls restricted is hidden from them too, and is not searched, or its value could be found by trying (ADR-0028).
 */
record HeldName(String column, Domains.Field field) {
  static HeldName of(Domains.Domain d) {
    return new HeldName(d.nameColumn(), d.byColumn(d.nameColumn()));
  }

  private boolean restricted() {
    return field != null && "restricted".equals(field.classification());
  }

  JsonNode shown(JsonNode name) {
    return field == null ? name : GoldenMasking.maskValue(name, field.classification(), field.mask(), true);
  }

  /** The search as a condition: by name and source key, or by source key alone. */
  Filter search(String q) {
    String like = "%" + q.trim().toLowerCase() + "%";
    return restricted() ? new Filter(" AND lower(source_key) LIKE ?", List.of(like))
        : new Filter(" AND (lower(coalesce(" + column + ", '')) LIKE ? OR lower(source_key) LIKE ?)", List.of(like, like));
  }
}
