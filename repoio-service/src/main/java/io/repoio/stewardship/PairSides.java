package io.repoio.stewardship;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.repoio.entities.Domains;
import io.repoio.golden.GoldenMasking;
import io.repoio.golden.GoldenStore;
import io.repoio.golden.Lake;
import io.repoio.modeling.Catalogue;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * The records possible duplicates are about, as a steward sees them: a golden record (g:&lt;master ID&gt;) or a source record
 * (n:&lt;source key&gt;) with its name, its phone masked, and the golden record it is in now.
 * Only stewards and administrators read them: what the model calls restricted stays hidden from them too.
 */
final class PairSides {
  private static final ObjectMapper M = new ObjectMapper();

  private final Map<String, JsonNode> rows;
  private final Domains.Field name;
  private final boolean phoneHidden;

  PairSides(Map<String, JsonNode> rows, Domains.Domain d, List<Catalogue.AttributeDef> model) {
    this.rows = rows;
    this.name = d.byColumn(d.nameColumn());
    // one key is made of every phone attribute, so one restricted phone hides it
    this.phoneHidden = model.stream().anyMatch(a -> "phone".equals(a.type()) && "restricted".equals(a.sensitivity()));
  }

  /** Reads the records of these uids, source and golden records side by side. */
  static PairSides read(Lake store, Domains.Domain d, List<Catalogue.AttributeDef> model, Collection<String> uids) {
    String name = d.nameColumn();
    List<String> keys = ids(uids, "n:");
    List<String> masters = ids(uids, "g:");
    var keysF = keys.isEmpty() ? null : store.async("SELECT s.source_key, s.source_system, s." + name + " AS name, s.phone_key, s.quality_score, x.master_id FROM staged."
        + d.name() + " s LEFT JOIN golden." + d.name() + "_xref x ON x.source_key = s.source_key WHERE s.source_key IN ("
        + Filter.placeholders(keys.size()) + ")", keys.toArray());
    var mastersF = masters.isEmpty() ? null : store.async("SELECT master_id, " + name + " AS name, phone_key, quality_score, status FROM golden."
        + d.name() + " WHERE master_id IN (" + Filter.placeholders(masters.size()) + ")", masters.toArray());
    Map<String, JsonNode> rows = new HashMap<>();
    if (keysF != null) {
      GoldenStore.get(keysF).forEach(r -> rows.put("n:" + r.path("source_key").asText(), r));
    }
    if (mastersF != null) {
      GoldenStore.get(mastersF).forEach(r -> rows.put("g:" + r.path("master_id").asText(), r));
    }
    return new PairSides(rows, d, model);
  }

  private static List<String> ids(Collection<String> uids, String kind) {
    return uids.stream().filter(u -> u.startsWith(kind)).map(u -> u.substring(2)).distinct().toList();
  }

  ObjectNode of(String uid) {
    ObjectNode o = M.createObjectNode();
    JsonNode r = rows.get(uid);
    o.put("uid", uid);
    o.put("kind", uid.startsWith("g:") ? "golden" : "source");
    if (uid.startsWith("g:")) {
      o.put("masterId", uid.substring(2));
    } else {
      o.put("sourceKey", uid.substring(2));
      o.put("masterId", r == null ? null : r.path("master_id").asText(null));
      o.put("sourceSystem", r == null ? null : r.path("source_system").asText(null));
    }
    o.set("name", r == null ? M.nullNode()
        : name == null ? r.path("name") : GoldenMasking.maskValue(r.path("name"), name.classification(), name.mask(), true));
    String phone = r == null ? null : r.path("phone_key").asText(null);
    o.put("phone", phone == null ? null : phoneHidden ? "••••" : phone.length() < 7 ? phone : phone.substring(0, 4) + "•••" + phone.substring(phone.length() - 3));
    o.set("quality", r == null ? M.nullNode() : r.path("quality_score"));
    return o;
  }
}
