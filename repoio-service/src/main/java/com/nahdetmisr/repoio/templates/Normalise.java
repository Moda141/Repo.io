package com.nahdetmisr.repoio.templates;

import java.text.Normalizer;
import java.util.Locale;

/** Values as the stream standardises them (repoio_stream/standardise.py), so a request compares with golden records. */
final class Normalise {
  private Normalise() {}

  static String digits(String s) {
    StringBuilder b = new StringBuilder();
    s.chars().forEach(c -> b.append(c >= 0x660 && c <= 0x669 ? (char) (c - 0x660 + '0') : c >= 0x6F0 && c <= 0x6F9 ? (char) (c - 0x6F0 + '0') : (char) c));
    return b.toString();
  }

  static String name(String s) {
    String t = Normalizer.normalize(digits(s), Normalizer.Form.NFKC).toLowerCase(Locale.ROOT)
        .replaceAll("[\\u064B-\\u0652\\u0670\\u0640]", "").replaceAll("[إأآٱ]", "ا")
        .replace("ة", "ه").replace("ى", "ي").replace("ؤ", "و").replace("ئ", "ي")
        .replaceAll("[^\\p{L}\\p{N}_\\s]", " ").replaceAll("\\s+", " ").trim();
    return t.isEmpty() ? null : t;
  }

  /** Egyptian numbers to +20…; another number with its + is kept; null when there is no digit. */
  static String phone(String s) {
    String d = digits(s).trim().replaceAll("[^0-9+]", "");
    if (d.isEmpty()) {
      return null;
    }
    if (d.startsWith("+")) {
      return d;
    }
    if (d.startsWith("0020")) {
      return "+" + d.substring(2);
    }
    if (d.startsWith("20") && (d.length() == 11 || d.length() == 12)) {
      return "+" + d;
    }
    if (d.startsWith("0") && d.length() >= 9 && d.length() <= 11) {
      return "+20" + d.substring(1);
    }
    return d.length() == 10 && d.startsWith("1") ? "+20" + d : digits(s).trim();
  }
}
