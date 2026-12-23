package com.nahdetmisr.repoio.templates;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nahdetmisr.repoio.api.FieldError;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/** A request field that holds rows: the columns its author defined, and the rows a requester sends (openspec/changes/request-tables). */
final class TableCheck {
  static final int COLUMNS = 20, ROWS = 200;
  private static final Set<String> TYPES = Set.of("text", "number", "date", "bool", "ref");
  private static final ObjectMapper M = new ObjectMapper();

  private TableCheck() {}

  static void definition(List<FieldError> e, Layout.Field f, TemplateCheck.Lists lists) {
    Layout.Table t = f.table();
    if (t.columns().isEmpty() || t.columns().size() > COLUMNS) {
      add(e, f, "columns", "Define 1 to " + COLUMNS + " columns for the table.", "عرّف من 1 إلى " + COLUMNS + " عمودًا للجدول.");
    }
    Set<String> seen = new HashSet<>();
    for (Layout.Column c : t.columns()) {
      if (c.path() == null || !c.path().matches("[A-Za-z][A-Za-z0-9_]{0,59}") || !seen.add(c.path()) || !c.named() || !TYPES.contains(c.type())) {
        add(e, f, "columns", "Each column has its own key, a name in Arabic and English and a type.", "لكل عمود مفتاح خاص به واسم بالعربية والإنجليزية ونوع.");
      } else if ("ref".equals(c.type()) && (c.list() == null || lists.codes(c.list()) == null)) {
        add(e, f, "list", "The list of column " + c.path() + " does not serve this domain and system.", "قائمة العمود " + c.path() + " لا تخدم هذا المجال والنظام.");
      }
    }
    if (!seen.containsAll(t.unique())) {
      add(e, f, "unique", "The columns that may not repeat are not all in the table.", "الأعمدة التي لا تتكرر ليست كلها في الجدول.");
    }
    if (t.min() < 0 || t.max() > ROWS || t.max() > 0 && t.max() < t.min()) {
      add(e, f, "rows", "The number of rows is between 0 and " + ROWS + ", the most not under the fewest.", "عدد الصفوف بين 0 و" + ROWS + "، والحد الأقصى ليس أقل من الأدنى.");
    }
  }

  /** v: the rows as JSON text, not empty. */
  static void rows(List<FieldError> e, Layout.Field f, String v, TemplateCheck.Lists lists) {
    Layout.Table t = f.table();
    JsonNode rows = read(v);
    if (rows == null || !rows.isArray()) {
      add(e, f, "format", "Send the table as a list of rows.", "أرسل الجدول كقائمة صفوف.");
      return;
    }
    int most = t.max() > 0 ? t.max() : ROWS;
    if (rows.size() < t.min() || rows.size() > most) {
      add(e, f, "rows", "The table takes " + t.min() + " to " + most + " rows.", "الجدول يقبل من " + t.min() + " إلى " + most + " صفًا.");
      return;
    }
    Map<String, Layout.Column> columns = t.columns().stream().collect(Collectors.toMap(Layout.Column::path, c -> c, (a, b) -> a));
    Map<List<String>, Integer> keys = new HashMap<>();
    for (int i = 0; i < rows.size(); i++) {
      row(e, f, i + 1, rows.get(i), columns, lists);
      JsonNode r = rows.get(i);
      List<String> key = t.unique().stream().map(c -> r.path(c).asText("").trim()).toList();
      Integer before = key.isEmpty() || key.contains("") ? null : keys.putIfAbsent(key, i + 1);
      if (before != null) {
        add(e, f, "unique", "Row " + (i + 1) + " repeats row " + before + ".", "الصف " + (i + 1) + " يكرر الصف " + before + ".");
      }
    }
  }

  private static void row(List<FieldError> e, Layout.Field f, int n, JsonNode r, Map<String, Layout.Column> columns, TemplateCheck.Lists lists) {
    if (!r.isObject()) {
      add(e, f, "format", "Row " + n + " is not a row.", "الصف " + n + " ليس صفًا صحيحًا.");
      return;
    }
    for (Iterator<String> it = r.fieldNames(); it.hasNext();) {
      String k = it.next();
      if (!columns.containsKey(k)) {
        add(e, f, "notOnForm", "Row " + n + ": the table has no column " + k + ".", "الصف " + n + ": لا يوجد عمود " + k + " في الجدول.");
      }
    }
    for (Layout.Column c : columns.values()) {
      JsonNode cell = r.path(c.path());
      String v = cell.isValueNode() && !cell.isNull() ? cell.asText().trim() : "";
      if (v.isEmpty()) {
        if (cell.isContainerNode() || c.required()) {
          add(e, f, "required", "Row " + n + ": fill " + c.en() + ".", "الصف " + n + ": املأ " + c.ar() + ".");
        }
        continue;
      }
      Set<String> codes = "ref".equals(c.type()) ? lists.codes(c.list()) : null;
      boolean ok = "ref".equals(c.type()) ? codes != null && codes.contains(v) : RequestCheck.format(c.type(), v);
      if (!ok) {
        add(e, f, "format", "Row " + n + ": the value of " + c.en() + " is not right.", "الصف " + n + ": قيمة " + c.ar() + " غير صحيحة.");
      }
    }
  }

  private static JsonNode read(String v) {
    try {
      return M.readTree(v);
    } catch (JsonProcessingException x) {
      return null;
    }
  }

  private static void add(List<FieldError> e, Layout.Field f, String rule, String en, String ar) {
    e.add(new FieldError(f.path(), rule, en, ar));
  }
}
