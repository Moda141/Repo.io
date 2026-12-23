package com.nahdetmisr.repoio.templates;

import com.fasterxml.jackson.databind.JsonNode;
import com.nahdetmisr.repoio.api.FieldError;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** The checks a version passes before it is reviewed (ADR-0015 §4). Nothing is read or written here. */
final class TemplateCheck {
  private static final Set<String> OPS = Set.of("eq", "ne", "in", "filled"), EFFECTS = Set.of("show", "require");

  /** Looks up reference data: a list's approved values for the template's domain and system, or null when it does not serve them. */
  interface Lists {
    Set<String> codes(String list);
  }

  private TemplateCheck() {}

  static List<FieldError> run(String type, JsonNode body, ModelView model, Lists lists) {
    Layout l = new Layout(body);
    List<FieldError> e = new ArrayList<>();
    if (l.name("en") == null || l.name("ar") == null) {
      add(e, "name", "required", "Name the template in Arabic and in English.", "اكتب اسم القالب بالعربية والإنجليزية.");
    }
    if (l.target() == null) {
      add(e, "target", "required", "Choose the system the template is for.", "اختر النظام الذي يخصه القالب.");
    }
    for (String p : l.repeated()) {
      add(e, p, "repeated", "The field is on the form twice.", "الحقل موجود مرتين في الفورم.");
    }
    for (Layout.Field f : l.fields().values()) {
      field(e, l, f, model, lists, "create".equals(type));
    }
    if (l.fields().values().stream().allMatch(Layout.Field::custom) && !"status".equals(type)) {
      add(e, "sections", "empty", "Add at least one attribute of the model to the form.", "أضف حقلًا واحدًا على الأقل من النموذج.");
    }
    if ("create".equals(type)) {
      model.required().stream().filter(p -> !l.fields().containsKey(p)).forEach(p ->
          add(e, p, "missingRequired", "The model requires this attribute, and it is not on the form.", "النموذج يشترط هذا الحقل وهو غير موجود في الفورم."));
      if (!l.matchCheck() || l.matchFields().isEmpty()) {
        add(e, "matchCheck", "required", "A create template checks for duplicates on at least one field.", "قالب الإنشاء لازم يفحص التكرار على حقل واحد على الأقل.");
      }
    }
    if ("status".equals(type) && l.fields().values().stream().anyMatch(f -> !f.custom())) {
      add(e, "sections", "status", "A deactivation changes no attribute: only request fields go on its form.", "طلب الإيقاف لا يغيّر بيانات السجل: حقول الطلب فقط.");
    }
    for (String p : l.matchFields()) {
      Layout.Field f = l.fields().get(p);
      if (f == null || f.custom()) {
        add(e, p, "matchField", "The duplicate check uses attributes that are on the form.", "فحص التكرار يستخدم حقول النموذج الموجودة في الفورم.");
      }
    }
    return e;
  }

  private static void field(List<FieldError> e, Layout l, Layout.Field f, ModelView model, Lists lists, boolean create) {
    String p = f.path();
    if (!f.custom() && !model.types().containsKey(p)) {
      add(e, p, "unknown", "The published model has no such attribute.", "النموذج المنشور لا يحتوي على هذا الحقل.");
      return;
    }
    if (f.custom() && f.type() == null) {
      add(e, p, "unknown", "The request field is not defined on the template.", "حقل الطلب غير معرّف في القالب.");
    }
    if (f.table() != null) {
      TableCheck.definition(e, f, lists);
    }
    Set<String> codes = f.list() == null ? null : lists.codes(f.list());
    if (f.list() != null && codes == null) {
      add(e, p, "list", "The reference list " + f.list() + " does not serve this domain and system.", "القائمة " + f.list() + " لا تخدم هذا الدومين والنظام.");
    }
    if (!f.custom() && !f.choices().isEmpty()) {
      add(e, p, "list", "A master-data field takes its values from a reference list.", "حقل البيانات الرئيسية ياخد قيمه من قائمة مرجعية.");
    }
    if (f.custom() && f.list() == null && f.choices().size() == 1) {
      add(e, p, "list", "A list typed on the template has at least two values.", "القائمة المكتوبة في القالب فيها قيمتان على الأقل.");
    }
    if (f.def() != null && codes != null && !codes.contains(f.def())) {
      add(e, p, "default", "The default is not an approved value of its list.", "القيمة الافتراضية ليست معتمدة في القائمة.");
    }
    boolean must = f.required() || model.required().contains(p);
    // a change shows the record's own value, so a read-only field is never empty there
    if (f.readonly() && must && f.def() == null && create) {
      add(e, p, "readonly", "A required field nobody can fill needs a default.", "حقل مطلوب للقراءة فقط يحتاج قيمة افتراضية.");
    }
    for (Layout.Condition c : new Layout.Condition[] {f.condition(), f.section()}) {
      if (c == null) {
        continue;
      }
      if (!l.fields().containsKey(c.field()) || c.field().equals(p) || !OPS.contains(c.op()) || !EFFECTS.contains(c.effect())
          || !"filled".equals(c.op()) && c.values().isEmpty()) {
        add(e, p, "condition", "The condition needs another field of the form and a value.", "الشرط يحتاج حقلًا آخر من الفورم وقيمة.");
      } else if ("show".equals(c.effect()) && must) {
        add(e, p, "hiddenRequired", "A required field cannot be hidden by a condition.", "حقل مطلوب لا يُخفى بشرط.");
      }
    }
  }

  private static void add(List<FieldError> e, String path, String rule, String en, String ar) {
    e.add(new FieldError(path, rule, en, ar));
  }
}
