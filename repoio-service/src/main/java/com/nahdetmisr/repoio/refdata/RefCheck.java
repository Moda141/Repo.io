package com.nahdetmisr.repoio.refdata;

import com.nahdetmisr.repoio.api.FieldError;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** The row-by-row check of a file against a list (ADR-0017 §1a, §2): nothing is written here. */
final class RefCheck {
  /** status: new, changed, unchanged or rejected. */
  record Row(int line, String code, String status, List<FieldError> errors, RefValue value) {}

  private RefCheck() {}

  /**
   * @param now the list's values, retired ones included
   * @param parents the parent list's approved, not retired codes; empty for a list without a parent list
   */
  static List<Row> run(RefList l, Map<String, RefValue> now, Set<String> parents, List<RefSheet.Line> lines) {
    Map<String, RefSheet.Line> good = new LinkedHashMap<>();
    Map<Integer, List<FieldError>> errors = new HashMap<>();
    Set<String> seen = new HashSet<>();
    for (RefSheet.Line x : lines) {
      List<FieldError> e = own(l, x, seen);
      errors.put(x.line(), e);
      if (e.isEmpty()) {
        good.put(x.value().code(), x);
      }
    }
    // a rejected row can take others with it (its children, or a code it was to free): again until nothing changes
    boolean moved = true;
    while (moved) {
      moved = false;
      Map<String, RefValue> after = new HashMap<>(now);
      good.values().forEach(x -> after.put(x.value().code(), x.value()));
      Map<String, String> holder = systemCodes(l, after, good.keySet());
      for (RefSheet.Line x : new ArrayList<>(good.values())) {
        List<FieldError> e = related(l, x.value(), after, now, good.keySet(), parents, holder);
        if (!e.isEmpty()) {
          errors.get(x.line()).addAll(e);
          good.remove(x.value().code());
          moved = true;
        }
      }
    }
    List<Row> out = new ArrayList<>();
    for (RefSheet.Line x : lines) {
      List<FieldError> e = errors.get(x.line());
      RefValue was = now.get(x.value().code());
      out.add(new Row(x.line(), x.value().code(), !e.isEmpty() ? "rejected" : was == null ? "new" : was.sameAs(x.value()) ? "unchanged" : "changed",
          List.copyOf(e), x.value()));
    }
    return out;
  }

  /** What a row says about itself. */
  private static List<FieldError> own(RefList l, RefSheet.Line x, Set<String> seen) {
    RefValue v = x.value();
    List<FieldError> e = new ArrayList<>();
    if (v.code().isEmpty() || v.code().length() > 40 || v.code().contains(";")) {
      e.add(err("code", "code", "A code of 1 to 40 characters is needed, without a semicolon.", "الكود مطلوب، من 1 إلى 40 حرفًا وبدون فاصلة منقوطة."));
    } else if (!seen.add(v.code())) {
      e.add(err("code", "duplicate", "The code appears twice in the file.", "الكود مكرر في الملف."));
    }
    if (v.nameAr().isEmpty()) {
      e.add(err("name_ar", "required", "The Arabic name is missing.", "الاسم بالعربية ناقص."));
    }
    if (v.nameEn().isEmpty()) {
      e.add(err("name_en", "required", "The English name is missing.", "الاسم بالإنجليزية ناقص."));
    }
    if (v.level() < 1 || v.level() > l.depth()) {
      e.add(err("level", "level", "The level is a number from 1 to " + l.depth() + ".", "المستوى رقم من 1 إلى " + l.depth() + "."));
    }
    List<String> unknown = v.systems().stream().filter(s -> !l.systems().contains(s)).toList();
    if (!unknown.isEmpty()) {
      e.add(err("systems", "unknown", "The list is not valid in: " + String.join(", ", unknown) + ".", "القائمة غير صالحة في: " + String.join(", ", unknown) + "."));
    }
    return e;
  }

  /** What a row says about other values: its parents, its children and the system codes. */
  private static List<FieldError> related(RefList l, RefValue v, Map<String, RefValue> after, Map<String, RefValue> now,
      Set<String> inFile, Set<String> parentCodes, Map<String, String> holder) {
    List<FieldError> e = new ArrayList<>();
    if ("parent".equals(l.kind())) {
      List<String> bad = v.parents().stream().filter(p -> !parentCodes.contains(p)).toList();
      if (v.parents().isEmpty() || !bad.isEmpty()) {
        e.add(err("parent_code", "parent", v.parents().isEmpty() ? "A parent from " + l.parentList() + " is needed."
            : "Not an approved value of " + l.parentList() + ": " + String.join(", ", bad) + ".",
            v.parents().isEmpty() ? "لازم أب من قائمة " + l.parentList() + "." : "ليست قيمة معتمدة في " + l.parentList() + ": " + String.join(", ", bad) + "."));
      }
    } else if (l.isTree()) {
      // the parent sits exactly one level up, so a cycle cannot be written
      RefValue p = v.parents().size() == 1 ? after.get(v.parents().get(0)) : null;
      boolean ok = v.level() == 1 ? v.parents().isEmpty() : p != null && !p.retired() && p.level() == v.level() - 1;
      if (!ok) {
        e.add(err("parent_code", "parent", v.level() == 1 ? "A value of the first level has no parent."
            : "One parent of level " + (v.level() - 1) + " is needed, in the list or in this file.",
            v.level() == 1 ? "قيمة المستوى الأول ليس لها أب." : "لازم أب واحد من المستوى " + (v.level() - 1) + "، في القائمة أو في الملف."));
      }
      RefValue was = now.get(v.code());
      if (was != null && was.level() != v.level() && now.values().stream()
          .anyMatch(c -> !c.retired() && !inFile.contains(c.code()) && c.parents().contains(v.code()))) {
        e.add(err("level", "children", "The value has values under it that this file does not move.", "تحت هذه القيمة قيم أخرى لم ينقلها الملف."));
      }
    }
    for (String s : l.systems()) {
      String held = holder.get(s + "\n" + v.codes().getOrDefault(s, v.code()));
      if (held != null && !held.equals(v.code())) {
        e.add(err("code_" + s, "duplicate", "Another value (" + held + ") has this code in " + s + ".", "قيمة أخرى (" + held + ") لها نفس الكود في " + s + "."));
      }
    }
    return e;
  }

  /** Who holds each code of each system: a value already in the list first, then the file's in code order; the others are refused. */
  private static Map<String, String> systemCodes(RefList l, Map<String, RefValue> after, Set<String> inFile) {
    Map<String, String> out = new HashMap<>();
    after.values().stream()
        .sorted(Comparator.comparing((RefValue v) -> inFile.contains(v.code())).thenComparing(RefValue::code))
        .forEach(v -> l.systems().forEach(s -> out.putIfAbsent(s + "\n" + v.codes().getOrDefault(s, v.code()), v.code())));
    return out;
  }

  private static FieldError err(String col, String rule, String en, String ar) {
    return new FieldError(col, rule, en, ar);
  }
}
