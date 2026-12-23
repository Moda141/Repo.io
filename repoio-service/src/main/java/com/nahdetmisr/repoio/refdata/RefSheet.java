package com.nahdetmisr.repoio.refdata;

import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.api.TemplateSheet;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import java.util.stream.IntStream;

/** The Excel template of a list (ADR-0017 §1a): one row per value, the hierarchy and the codes per system in its columns. */
final class RefSheet {
  static final int MAX_ROWS = 20_000;

  /** A row as it stands in the file. */
  record Line(int line, RefValue value, String levelText) {}

  private RefSheet() {}

  static List<String> columns(RefList l) {
    List<String> c = new ArrayList<>(List.of("code", "name_ar", "name_en"));
    if (l.isTree()) {
      c.add("level");
    }
    if (!"flat".equals(l.kind())) {
      c.add("parent_code");
    }
    l.systems().forEach(s -> c.add("code_" + s));
    c.add("systems");
    return c;
  }

  static byte[] write(RefList l, Collection<RefValue> values) {
    List<String> cols = columns(l);
    return TemplateSheet.write(l.code(), cols.stream().map(c -> column(l, c)).toList(),
        values.stream().map(v -> cols.stream().map(c -> cell(v, c)).toList()).toList(), MAX_ROWS);
  }

  private static String cell(RefValue v, String column) {
    return switch (column) {
      case "code" -> v.code();
      case "name_ar" -> v.nameAr();
      case "name_en" -> v.nameEn();
      case "level" -> String.valueOf(v.level());
      case "parent_code" -> String.join(";", v.parents());
      case "systems" -> String.join(";", v.systems());
      default -> v.codes().getOrDefault(column.substring("code_".length()), "");
    };
  }

  /** What a column takes, as RefCheck reads it. */
  private static TemplateSheet.Column column(RefList l, String c) {
    String systems = String.join(", ", l.systems());
    return switch (c) {
      case "code" -> col(c, true, "كود القيمة في Repo.io، حتى 40 حرفًا وبدون فاصلة منقوطة، ولا يتكرر.",
          "The value's code in Repo.io, up to 40 characters, no semicolon, never twice.", "01");
      case "name_ar" -> new TemplateSheet.Column(c, true, "الاسم بالعربية.", "The name in Arabic.", "القيمة", List.of(), true);
      case "name_en" -> col(c, true, "الاسم بالإنجليزية.", "The name in English.", "Value");
      case "level" -> new TemplateSheet.Column(c, true, "رقم المستوى: من 1 (الأعلى) إلى " + l.depth() + ".",
          "The level's number, from 1 (the top) to " + l.depth() + ".", "1",
          IntStream.rangeClosed(1, l.depth()).mapToObj(String::valueOf).toList(), false);
      case "parent_code" -> l.isTree()
          ? col(c, false, "كود القيمة التي تعلوها بمستوى واحد. يُترك فارغًا للمستوى 1.", "The code of the value one level up. Empty for level 1.", "01")
          : col(c, true, "كود الأب من قائمة " + l.parentList() + "، ويُفصل بين أكثر من أب بفاصلة منقوطة.",
              "The parent's code in the list " + l.parentList() + "; separate several with a semicolon.", "01");
      case "systems" -> col(c, false, "الأنظمة التي تصلح فيها القيمة: " + systems + "، ويُفصل بينها بفاصلة منقوطة. إذا تُرك فارغًا فهي تصلح فيها كلها.",
          "The systems the value is valid in: " + systems + ", separated by a semicolon. Empty means all of them.", String.join(";", l.systems()));
      default -> col(c, false, "الكود في نظام " + c.substring("code_".length()) + " إذا اختلف عن العمود code.",
          "The code in " + c.substring("code_".length()) + " when it differs from the column code.", "");
    };
  }

  private static TemplateSheet.Column col(String name, boolean required, String ar, String en, String example) {
    return new TemplateSheet.Column(name, required, ar, en, example, List.of(), false);
  }

  static List<Line> read(RefList l, List<List<String>> table) {
    if (table.isEmpty()) {
      throw ProblemException.badRequest("empty_file", "The file has no rows. Start from the list's template.");
    }
    List<String> head = table.get(0).stream().map(x -> x.trim().toLowerCase(Locale.ROOT)).toList();
    List<String> missing = columns(l).stream().filter(c -> !c.startsWith("code_") && !c.equals("systems") && !head.contains(c)).toList();
    if (!missing.isEmpty()) {
      throw ProblemException.badRequest("missing_columns", "The file is missing these columns: " + String.join(", ", missing)
          + ". Start from the list's template.");
    }
    if (table.size() - 1 > MAX_ROWS) {
      throw ProblemException.badRequest("too_many_rows", "At most " + MAX_ROWS + " values per file.");
    }
    List<Line> out = new ArrayList<>();
    for (int i = 1; i < table.size(); i++) {
      List<String> r = table.get(i);
      if (r.stream().allMatch(String::isBlank)) {
        continue;
      }
      Map<String, String> v = new TreeMap<>();
      for (int c = 0; c < head.size(); c++) {
        v.put(head.get(c), c < r.size() ? r.get(c).trim() : "");
      }
      Map<String, String> codes = new TreeMap<>();
      l.systems().forEach(s -> {
        String c = v.getOrDefault("code_" + s, "");
        if (!c.isEmpty() && !c.equals(v.get("code"))) {
          codes.put(s, c);
        }
      });
      String level = l.isTree() ? v.getOrDefault("level", "") : "1";
      out.add(new Line(i + 1, new RefValue(v.getOrDefault("code", ""), v.getOrDefault("name_ar", ""), v.getOrDefault("name_en", ""),
          level.matches("[1-9]") ? Integer.parseInt(level) : 0, split(v.get("parent_code")), split(v.get("systems")), codes, false), level));
    }
    return out;
  }

  private static List<String> split(String s) {
    return s == null || s.isBlank() ? List.of()
        : Arrays.stream(s.split("[;؛]")).map(String::trim).filter(x -> !x.isEmpty()).distinct().sorted().toList();
  }
}
