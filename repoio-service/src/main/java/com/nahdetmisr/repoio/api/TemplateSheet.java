package com.nahdetmisr.repoio.api;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.List;
import org.apache.poi.ss.usermodel.BorderStyle;
import org.apache.poi.ss.usermodel.DataValidation;
import org.apache.poi.ss.usermodel.FillPatternType;
import org.apache.poi.ss.usermodel.HorizontalAlignment;
import org.apache.poi.ss.usermodel.PatternFormatting;
import org.apache.poi.ss.usermodel.ReadingOrder;
import org.apache.poi.ss.usermodel.VerticalAlignment;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.ss.util.CellRangeAddressList;
import org.apache.poi.xssf.usermodel.XSSFCellStyle;
import org.apache.poi.xssf.usermodel.XSSFColor;
import org.apache.poi.xssf.usermodel.XSSFConditionalFormattingRule;
import org.apache.poi.xssf.usermodel.XSSFFont;
import org.apache.poi.xssf.usermodel.XSSFRow;
import org.apache.poi.xssf.usermodel.XSSFSheet;
import org.apache.poi.xssf.usermodel.XSSFSheetConditionalFormatting;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

/**
 * The look of every Excel template the service hands out, the same as the console's own (util/xlsxTemplate.js): the first
 * sheet is what is filled and read back (column names in row 1), the second says in Arabic and English what each column takes.
 */
public final class TemplateSheet {
  /** choices: what the cell offers, empty for free text; arabic: written right to left. */
  public record Column(String name, boolean required, String ar, String en, String example, List<String> choices, boolean arabic) {}

  private static final String FONT = "Arial", INK = "061235", VIOLET = "7C3AED", SLATE = "5B6472", MIST = "F2F0F8", LINE = "DCD8F3";
  private static final int WIDTH = 24, GUIDE_WIDTH = 52;

  private TemplateSheet() {}

  public static byte[] write(String name, List<Column> columns, List<List<String>> rows, int maxRows) {
    try (XSSFWorkbook wb = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
      data(wb, wb.createSheet(name), columns, rows, maxRows);
      guide(wb, wb.createSheet("Guide - \u062f\u0644\u064a\u0644"), columns);
      wb.write(out);
      return out.toByteArray();
    } catch (IOException e) {
      throw new IllegalStateException(e);
    }
  }

  private static void data(XSSFWorkbook wb, XSSFSheet sheet, List<Column> columns, List<List<String>> rows, int maxRows) {
    XSSFCellStyle must = head(wb, VIOLET), may = head(wb, SLATE), text = text(wb, false), arabic = text(wb, true);
    XSSFRow h = sheet.createRow(0);
    h.setHeightInPoints(26);
    for (int i = 0; i < columns.size(); i++) {
      Column c = columns.get(i);
      sheet.setDefaultColumnStyle(i, c.arabic() ? arabic : text);
      sheet.setColumnWidth(i, WIDTH * 256);
      h.createCell(i).setCellValue(c.name());
      h.getCell(i).setCellStyle(c.required() ? must : may);
      if (!c.choices().isEmpty()) {
        DataValidation v = sheet.getDataValidationHelper().createValidation(sheet.getDataValidationHelper()
            .createExplicitListConstraint(c.choices().toArray(String[]::new)), new CellRangeAddressList(1, maxRows, i, i));
        v.setShowErrorBox(true);
        sheet.addValidationData(v);
      }
    }
    int r = 1;
    for (List<String> values : rows) {
      XSSFRow row = sheet.createRow(r++);
      for (int i = 0; i < columns.size(); i++) {
        row.createCell(i).setCellValue(values.get(i));
        row.getCell(i).setCellStyle(columns.get(i).arabic() ? arabic : text);
      }
    }
    sheet.createFreezePane(0, 1);
    sheet.setAutoFilter(new CellRangeAddress(0, Math.max(rows.size(), 1), 0, columns.size() - 1));
    lines(sheet, columns.size(), maxRows);
  }

  /** Lines and banding follow what is filled, so an empty row stays empty for the reader. */
  private static void lines(XSSFSheet sheet, int width, int maxRows) {
    String filled = "COUNTA($A2:$" + org.apache.poi.ss.util.CellReference.convertNumToColString(width - 1) + "2)>0";
    XSSFSheetConditionalFormatting f = sheet.getSheetConditionalFormatting();
    XSSFConditionalFormattingRule band = f.createConditionalFormattingRule("AND(MOD(ROW(),2)=1," + filled + ")"),
        line = f.createConditionalFormattingRule(filled);
    PatternFormatting fill = band.createPatternFormatting();
    fill.setFillBackgroundColor(color(MIST));
    fill.setFillPattern(PatternFormatting.SOLID_FOREGROUND);
    var b = line.createBorderFormatting();
    b.setBorderBottom(BorderStyle.THIN);
    b.setBottomBorderColor(color(LINE));
    f.addConditionalFormatting(new CellRangeAddress[] {new CellRangeAddress(1, maxRows, 0, width - 1)}, band, line);
  }

  private static void guide(XSSFWorkbook wb, XSSFSheet sheet, List<Column> columns) {
    XSSFCellStyle head = head(wb, INK), text = text(wb, false), arabic = text(wb, true);
    List.of(text, arabic).forEach(s -> s.setWrapText(true));
    List<String> titles = List.of("Column - \u0627\u0644\u0639\u0645\u0648\u062f", "Required - \u0645\u0637\u0644\u0648\u0628", "What to write",
        "\u0645\u0627 \u064a\u064f\u0643\u062a\u0628", "Example - \u0645\u062b\u0627\u0644");
    int[] widths = {WIDTH, WIDTH, GUIDE_WIDTH, GUIDE_WIDTH, WIDTH};
    XSSFRow h = sheet.createRow(0);
    h.setHeightInPoints(26);
    for (int i = 0; i < titles.size(); i++) {
      sheet.setColumnWidth(i, widths[i] * 256);
      h.createCell(i).setCellValue(titles.get(i));
      h.getCell(i).setCellStyle(head);
    }
    int r = 1;
    for (Column c : columns) {
      XSSFRow row = sheet.createRow(r++);
      List<String> v = List.of(c.name(), c.required() ? "Yes - \u0646\u0639\u0645" : "No - \u0644\u0627", c.en(), c.ar(), c.example());
      for (int i = 0; i < v.size(); i++) {
        row.createCell(i).setCellValue(v.get(i));
        row.getCell(i).setCellStyle(i == 3 ? arabic : text);
      }
    }
    sheet.createFreezePane(0, 1);
  }

  private static XSSFCellStyle head(XSSFWorkbook wb, String fill) {
    XSSFCellStyle s = wb.createCellStyle();
    XSSFFont f = font(wb);
    f.setBold(true);
    f.setColor(color("FFFFFF"));
    s.setFont(f);
    s.setFillForegroundColor(color(fill));
    s.setFillPattern(FillPatternType.SOLID_FOREGROUND);
    s.setAlignment(HorizontalAlignment.LEFT);
    s.setIndention((short) 1);
    s.setVerticalAlignment(VerticalAlignment.CENTER);
    return s;
  }

  /** Cells are text: a code such as 01 keeps its zero. */
  private static XSSFCellStyle text(XSSFWorkbook wb, boolean arabic) {
    XSSFCellStyle s = wb.createCellStyle();
    s.setFont(font(wb));
    s.setDataFormat(wb.createDataFormat().getFormat("@"));
    s.setVerticalAlignment(VerticalAlignment.CENTER);
    s.setAlignment(arabic ? HorizontalAlignment.RIGHT : HorizontalAlignment.LEFT);
    s.setReadingOrder(arabic ? ReadingOrder.RIGHT_TO_LEFT : ReadingOrder.LEFT_TO_RIGHT);
    s.setIndention((short) 1);
    return s;
  }

  private static XSSFFont font(XSSFWorkbook wb) {
    XSSFFont f = wb.createFont();
    f.setFontName(FONT);
    f.setFontHeightInPoints((short) 11);
    return f;
  }

  private static XSSFColor color(String hex) {
    return new XSSFColor(new byte[] {(byte) Integer.parseInt(hex.substring(0, 2), 16), (byte) Integer.parseInt(hex.substring(2, 4), 16),
        (byte) Integer.parseInt(hex.substring(4, 6), 16)}, null);
  }
}
