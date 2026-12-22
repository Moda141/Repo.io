package com.nahdetmisr.repoio.api;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.DataFormatter;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

/** Reads an uploaded Excel or CSV file as text cells (users, reference data). */
public final class Spreadsheets {
  private Spreadsheets() {}

  /** The first sheet, row by row; the first row gives the width, gaps stay as empty rows so line numbers hold. */
  public static List<List<String>> readXlsx(byte[] file) {
    try (Workbook wb = new XSSFWorkbook(new ByteArrayInputStream(file))) {
      Sheet sheet = wb.getSheetAt(0);
      DataFormatter fmt = new DataFormatter(Locale.ROOT);
      List<List<String>> out = new ArrayList<>();
      int width = 0;
      for (Row row : sheet) {
        if (row.getRowNum() == sheet.getFirstRowNum()) {
          width = Math.max(row.getLastCellNum(), 0);
        }
        // Keep line numbers: insert empty rows for gaps.
        while (out.size() < row.getRowNum() - sheet.getFirstRowNum()) {
          out.add(List.of());
        }
        List<String> cells = new ArrayList<>();
        for (int c = 0; c < Math.max(width, row.getLastCellNum()); c++) {
          Cell cell = row.getCell(c, Row.MissingCellPolicy.RETURN_BLANK_AS_NULL);
          cells.add(cell == null ? "" : fmt.formatCellValue(cell));
        }
        out.add(cells);
      }
      return out;
    } catch (IOException | RuntimeException e) {
      throw ProblemException.badRequest("unreadable_file",
          "The file could not be read. Save it as Excel (.xlsx) from the template and try again.");
    }
  }

  public static List<List<String>> readCsv(byte[] file) {
    String text = new String(file, StandardCharsets.UTF_8);
    if (text.startsWith("﻿")) {
      text = text.substring(1);
    }
    List<List<String>> out = new ArrayList<>();
    List<String> row = new ArrayList<>();
    StringBuilder cur = new StringBuilder();
    boolean quoted = false;
    for (int i = 0; i < text.length(); i++) {
      char ch = text.charAt(i);
      if (quoted) {
        if (ch == '"' && i + 1 < text.length() && text.charAt(i + 1) == '"') {
          cur.append('"');
          i++;
        } else if (ch == '"') {
          quoted = false;
        } else {
          cur.append(ch);
        }
      } else if (ch == '"') {
        quoted = true;
      } else if (ch == ',') {
        row.add(cur.toString());
        cur.setLength(0);
      } else if (ch == '\n' || ch == '\r') {
        if (ch == '\r' && i + 1 < text.length() && text.charAt(i + 1) == '\n') {
          i++;
        }
        row.add(cur.toString());
        cur.setLength(0);
        out.add(row);
        row = new ArrayList<>();
      } else {
        cur.append(ch);
      }
    }
    if (cur.length() > 0 || !row.isEmpty()) {
      row.add(cur.toString());
      out.add(row);
    }
    return out;
  }
}
