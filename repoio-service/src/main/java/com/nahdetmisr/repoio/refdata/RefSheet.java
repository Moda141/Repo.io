package com.nahdetmisr.repoio.refdata;

import com.nahdetmisr.repoio.api.ProblemException;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import org.apache.poi.ss.usermodel.CellStyle;
import org.apache.poi.ss.usermodel.Font;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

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
    try (XSSFWorkbook wb = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
      Sheet sheet = wb.createSheet(l.code());
      CellStyle text = wb.createCellStyle();
      text.setDataFormat(wb.createDataFormat().getFormat("@"));  // a code such as 01 stays text
      CellStyle head = wb.createCellStyle();
      Font bold = wb.createFont();
      bold.setBold(true);
      head.setFont(bold);
      Row h = sheet.createRow(0);
      for (int i = 0; i < cols.size(); i++) {
        sheet.setDefaultColumnStyle(i, text);
        sheet.setColumnWidth(i, 22 * 256);
        h.createCell(i).setCellValue(cols.get(i));
        h.getCell(i).setCellStyle(head);
      }
      sheet.createFreezePane(0, 1);
      int r = 1;
      for (RefValue v : values) {
        Row row = sheet.createRow(r++);
        for (int i = 0; i < cols.size(); i++) {
          String c = cols.get(i);
          row.createCell(i).setCellValue(switch (c) {
            case "code" -> v.code();
            case "name_ar" -> v.nameAr();
            case "name_en" -> v.nameEn();
            case "level" -> String.valueOf(v.level());
            case "parent_code" -> String.join(";", v.parents());
            case "systems" -> String.join(";", v.systems());
            default -> v.codes().getOrDefault(c.substring("code_".length()), "");
          });
          row.getCell(i).setCellStyle(text);
        }
      }
      wb.write(out);
      return out.toByteArray();
    } catch (IOException e) {
      throw new IllegalStateException(e);
    }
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
