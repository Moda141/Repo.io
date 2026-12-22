package com.nahdetmisr.repoio.modeling;

import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * How alike two source columns are, by name and by the kind of value they hold, and how alike two texts are
 * (openspec/changes/source-table-model-view §3). It suggests and checks links between source tables only: which records
 * are the same entity stays with Splink. Pure functions.
 */
final class ColumnLikeness {
  private static final Pattern GUID = Pattern.compile("(?i)[0-9a-f]{8}-?([0-9a-f]{4}-?){3}[0-9a-f]{12}");
  private static final Pattern DATE = Pattern.compile("\\d{4}-\\d{2}-\\d{2}.*|/Date\\(.*|\\d{1,2}/\\d{1,2}/\\d{4}.*");
  private static final Pattern NUMBER = Pattern.compile("\\+?\\d+");
  private static final Pattern CODE = Pattern.compile("(?=.*\\d)[\\p{L}\\d._/-]+");
  private static final Map<String, String> SAME = new HashMap<>();
  /** words that say a column identifies something */
  private static final Set<String> KEYS = Set.of("id", "tax", "mobile", "phone", "email");

  static {
    for (String w : List.of("code", "no", "num", "nr", "number", "key", "identifier")) {
      SAME.put(w, "id");
    }
    SAME.put("telephone", "phone");
    SAME.put("tel", "phone");
    SAME.put("cell", "mobile");
    SAME.put("mail", "email");
  }

  private ColumnLikeness() {}

  /** "OwnerPartyID", "owner_party_id" and "Owner Party Code" are the same words. */
  static List<String> words(String column) {
    List<String> out = new ArrayList<>();
    String s = column.replaceAll("(\\p{Ll}|\\d)(\\p{Lu})", "$1 $2").replaceAll("(\\p{Lu})(\\p{Lu}\\p{Ll})", "$1 $2");
    for (String w : s.split("[^\\p{L}\\d]+")) {
      if (!w.isBlank()) {
        String l = w.toLowerCase(Locale.ROOT);
        out.add(SAME.getOrDefault(l, l));
      }
    }
    return out;
  }

  static boolean key(String column) {
    return words(column).stream().anyMatch(KEYS::contains);
  }

  /** 0 to 1: the words two names share, or how alike they are spelt, whichever says more. */
  static double names(String a, String b) {
    Set<String> x = new LinkedHashSet<>(words(a));
    Set<String> y = new LinkedHashSet<>(words(b));
    if (x.isEmpty() || y.isEmpty()) {
      return 0;
    }
    long shared = x.stream().filter(y::contains).count();
    double byWords = 2.0 * shared / (x.size() + y.size());
    double bySpelling = similarity(String.join("", x), String.join("", y));
    return Math.max(byWords, bySpelling >= 0.85 ? bySpelling : 0);
  }

  /** What a column holds, by most of its values: guid, email, date, number, code (letters with digits) or text. */
  static String kind(Collection<String> values) {
    Map<String, Integer> n = new HashMap<>();
    values.stream().filter(v -> v != null && !v.isBlank()).forEach(v -> n.merge(kind(v.trim()), 1, Integer::sum));
    return n.entrySet().stream().max(Map.Entry.comparingByValue()).map(Map.Entry::getKey).orElse("empty");
  }

  private static String kind(String v) {
    return GUID.matcher(v).matches() ? "guid" : DATE.matcher(v).matches() ? "date" : NUMBER.matcher(v).matches() ? "number"
        : v.contains("@") ? "email" : CODE.matcher(v).matches() ? "code" : "text";
  }

  /** Dates and empty columns never link; a code may hold numbers only on one side. */
  static boolean comparable(String a, String b) {
    if (Set.of("date", "empty").contains(a) || Set.of("date", "empty").contains(b)) {
      return false;
    }
    Set<String> codes = Set.of("number", "code");
    return a.equals(b) || (codes.contains(a) && codes.contains(b));
  }

  /** As the exact comparison reads a value: without outer spaces and letter case. */
  static String exact(String v) {
    return v == null ? "" : v.trim().toLowerCase(Locale.ROOT);
  }

  /** As the fuzzy comparison reads a value: also the Arabic letters often written for one another, and marks, as one. */
  static String fuzzy(String v) {
    return exact(v).replaceAll("[\\u064B-\\u0652\\u0640]", "").replaceAll("[أإآ]", "ا").replace('ة', 'ه').replace('ى', 'ي')
        .replaceAll("\\s+", " ");
  }

  /** Jaro-Winkler, 0 to 1. */
  static double similarity(String a, String b) {
    if (a.equals(b)) {
      return a.isEmpty() ? 0 : 1;
    }
    int la = a.length();
    int lb = b.length();
    if (la == 0 || lb == 0) {
      return 0;
    }
    int range = Math.max(0, Math.max(la, lb) / 2 - 1);
    boolean[] ma = new boolean[la];
    boolean[] mb = new boolean[lb];
    int m = 0;
    for (int i = 0; i < la; i++) {
      for (int j = Math.max(0, i - range); j < Math.min(lb, i + range + 1); j++) {
        if (!mb[j] && a.charAt(i) == b.charAt(j)) {
          ma[i] = true;
          mb[j] = true;
          m++;
          break;
        }
      }
    }
    if (m == 0) {
      return 0;
    }
    int moved = 0;
    for (int i = 0, j = 0; i < la; i++) {
      if (ma[i]) {
        while (!mb[j]) {
          j++;
        }
        if (a.charAt(i) != b.charAt(j++)) {
          moved++;
        }
      }
    }
    double jaro = ((double) m / la + (double) m / lb + (m - moved / 2.0) / m) / 3;
    int prefix = 0;
    while (prefix < Math.min(4, Math.min(la, lb)) && a.charAt(prefix) == b.charAt(prefix)) {
      prefix++;
    }
    return jaro + prefix * 0.1 * (1 - jaro);
  }
}
