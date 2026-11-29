package com.nahdetmisr.repoio.golden;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.nahdetmisr.repoio.api.ProblemException;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.Properties;

/**
 * Reads golden customers from Apache Iceberg through Trino (data plane, CLAUDE.md §2). Read-only: only the mastering
 * job writes golden tables (ADR-0020).
 */
public class GoldenStore {
  private static final ObjectMapper M = new ObjectMapper();
  static final String COLS = "master_id, name, name_en, account_type, segment, commercial_register, tax_number, "
      + "national_id, parent_name, linked_account_id, mobile1, mobile2, mobile3, phone, whatsapp, contact_mobile, "
      + "email, state_id, city, street, postal_code, sales_district, main_territory_id, territory1_id, territory2_id, "
      + "final_subject, promotion_group, classification_group, json_format(CAST(final_stages AS JSON)) AS final_stages, "
      + "json_format(CAST(sales_areas AS JSON)) AS sales_areas, json_format(CAST(source_keys AS JSON)) AS source_keys, "
      + "quality_score, status, rule_version, model_version, version, CAST(created_at AS varchar) AS created_at, "
      + "CAST(changed_at AS varchar) AS changed_at";

  private final String url;

  public GoldenStore(String url) {
    this.url = url == null ? "" : url;
  }

  public boolean configured() {
    return !url.isBlank();
  }

  private Connection connect() throws SQLException {
    if (!configured()) {
      throw new ProblemException(503, "golden_store_unavailable",
          "Golden records are read from Iceberg through Trino, which is not configured here (REPOIO_TRINO_URL).");
    }
    Properties p = new Properties();
    p.setProperty("user", "repoio-service");
    return DriverManager.getConnection(url, p);
  }

  public ArrayNode query(String sql, Object... params) {
    try (Connection c = connect(); PreparedStatement ps = c.prepareStatement(sql)) {
      for (int i = 0; i < params.length; i++) {
        ps.setObject(i + 1, params[i]);
      }
      try (ResultSet rs = ps.executeQuery()) {
        ResultSetMetaData md = rs.getMetaData();
        ArrayNode out = M.createArrayNode();
        while (rs.next()) {
          ObjectNode o = out.addObject();
          for (int i = 1; i <= md.getColumnCount(); i++) {
            String name = md.getColumnLabel(i);
            Object v = rs.getObject(i);
            if (v == null) {
              o.putNull(name);
            } else if (v instanceof Number n) {
              o.put(name, n.doubleValue() % 1 == 0 && !(v instanceof Double) ? n.longValue() : n.doubleValue());
            } else if (name.equals("sales_areas") || name.equals("source_keys") || name.equals("final_stages")) {
              o.set(name, parse(v.toString()));
            } else {
              o.put(name, v.toString());
            }
          }
        }
        return out;
      }
    } catch (SQLException e) {
      String msg = e.getMessage() == null ? "" : e.getMessage();
      if (msg.contains("does not exist") || msg.contains("not found")) {
        return M.createArrayNode(); // no golden table yet: nothing mastered so far
      }
      throw new ProblemException(503, "golden_store_error", "The golden store did not answer: " + msg);
    }
  }

  private static JsonNode parse(String s) {
    try {
      return M.readTree(s);
    } catch (Exception e) {
      return M.getNodeFactory().textNode(s);
    }
  }

  public static List<Object> params(Object... p) {
    return new ArrayList<>(List.of(p));
  }
}
