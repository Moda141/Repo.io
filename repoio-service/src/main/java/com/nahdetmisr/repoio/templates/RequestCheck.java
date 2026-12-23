package com.nahdetmisr.repoio.templates;

import com.nahdetmisr.repoio.api.FieldError;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/** A requester's values against the version they were filled in (ADR-0015 §4): the same check for the form and the request. */
final class RequestCheck {
  private static final Pattern EMAIL = Pattern.compile("^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$"), DATE = Pattern.compile("^\\d{4}-\\d{2}-\\d{2}$"),
      NUMBER = Pattern.compile("^-?\\d+(\\.\\d+)?$"), DIGITS = Pattern.compile("^[0-9 \\-]+$"), PHONE = Pattern.compile("^\\+?[0-9][0-9 \\-]{5,18}[0-9]$");
  private static final int MAX = 2000;

  private RequestCheck() {}

  /** values: model attributes and "c:" custom fields alike. For a change only what differs is sent, so nothing is missing. */
  static List<FieldError> run(String type, Layout l, ModelView model, Map<String, String> values, TemplateCheck.Lists lists) {
    List<FieldError> e = new ArrayList<>();
    Map<String, String> all = new LinkedHashMap<>(values);
    for (String p : values.keySet()) {
      if (!l.fields().containsKey(p)) {
        e.add(new FieldError(p, "notOnForm", "The template has no such field.", "القالب لا يحتوي على هذا الحقل."));
      }
    }
    for (Layout.Field f : l.fields().values()) {
      String v = all.get(f.path());
      boolean has = v != null && !v.isBlank(), shown = Layout.shown(f, all);
      if (!has) {
        boolean must = Layout.required(f, all, "create".equals(type) && model.required().contains(f.path()));
        if (shown && must && ("create".equals(type) || f.custom() || values.containsKey(f.path()))) {
          e.add(new FieldError(f.path(), "required", "This field is required.", "حقل مطلوب."));
        }
        continue;
      }
      if (!shown) {
        e.add(new FieldError(f.path(), "hidden", "This field does not apply to these values.", "هذا الحقل لا ينطبق على هذه القيم."));
        continue;
      }
      if (f.readonly() && !v.equals(f.def())) {
        e.add(new FieldError(f.path(), "readonly", "The template fixes this value.", "القالب يثبّت هذه القيمة."));
      }
      if (f.table() != null) {
        TableCheck.rows(e, f, v, lists);
        continue;
      }
      Set<String> codes = f.list() != null ? lists.codes(f.list()) : f.choices().isEmpty() ? null : Set.copyOf(f.choices());
      if (f.list() != null && codes == null || codes != null && !codes.contains(v)) {
        e.add(new FieldError(f.path(), "list", "Choose a value from the list.", "اختر قيمة من القائمة."));
      } else if (codes == null && !format(f.custom() ? f.type() : model.types().get(f.path()), v)) {
        e.add(new FieldError(f.path(), "format", "The value does not have the right format.", "صيغة القيمة غير صحيحة."));
      }
    }
    return e;
  }

  static boolean format(String type, String v) {
    return v.length() <= MAX && switch (type == null ? "" : type) {
      case "email" -> EMAIL.matcher(v).matches();
      case "date" -> DATE.matcher(v).matches();
      case "number" -> NUMBER.matcher(v).matches();
      case "digits" -> DIGITS.matcher(v).matches();
      case "phone" -> PHONE.matcher(v).matches();
      case "boolean", "bool" -> v.equals("true") || v.equals("false");
      default -> true;
    };
  }
}
