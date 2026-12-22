package com.nahdetmisr.repoio.dq;

import com.nahdetmisr.repoio.api.ProblemException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Predicate;
import java.util.regex.Pattern;
import java.util.regex.PatternSyntaxException;

/**
 * What a data quality test may say (openspec/changes/data-quality-tests-m3): its check, its settings and what a failure
 * does. The check itself runs in the stream, on Great Expectations; nothing is evaluated here.
 */
final class DqDefinition {
  static final Set<String> TABLE = Set.of("rowCount", "fresh"), CHECKS = Set.of("notNull", "requiredWhen", "rowCount", "unique", "inList", "pattern",
      "length", "range", "notFuture", "fresh");
  /** Decided over the whole table, so they cannot hold or flag one arriving record. */
  static final Set<String> WHOLE = Set.of("rowCount", "fresh", "unique");
  private static final Set<String> SEVERITIES = Set.of("quarantine", "flag", "warn");
  /** The pattern runs in Python and in Java: only what both read alike, and nothing that can take forever on one value. */
  private static final Pattern ESCAPES = Pattern.compile("\\\\[^dDwWsSb\\p{Punct}]"), GROUPS = Pattern.compile("\\(\\?(?![:=!])"),
      POSSESSIVE = Pattern.compile("[*+?}]\\+"), NESTED = Pattern.compile("\\([^()]*[*+][^()]*\\)[*+{]"), CLASSES = Pattern.compile("&&|\\[\\[|\\[[^\\]\\\\]+\\[");

  private DqDefinition() {}

  /** The settings of a check, cleaned; column: whether a name is one the target has; list: whether a list has values. */
  static Map<String, Object> params(String check, Map<String, Object> in, Predicate<String> column, Predicate<String> list) {
    Map<String, Object> p = in == null ? Map.of() : in, out = new LinkedHashMap<>();
    switch (check) {
      case "requiredWhen" -> {
        String c = text(p, "whenCol"), v = text(p, "whenVal");
        if (!column.test(c) || v.isEmpty() || v.length() > 200) {
          throw bad("Choose the column and the value of the condition.");
        }
        out.put("whenCol", c);
        out.put("whenVal", v);
      }
      case "inList" -> {
        String l = text(p, "list");
        if (!list.test(l)) {
          throw bad("Choose a reference list that has values in use.");
        }
        out.put("list", l);
      }
      case "pattern" -> {
        String r = text(p, "regex");
        pattern(r);
        out.put("regex", r);
        String preset = text(p, "preset");
        if (!preset.isEmpty() && preset.length() <= 40) {
          out.put("preset", preset);
        }
      }
      case "length", "range", "rowCount" -> {
        BigDecimal min = number(p, "min"), max = number(p, "max");
        boolean whole = !"range".equals(check);
        if (min == null && max == null || min != null && max != null && min.compareTo(max) > 0 || whole && (!count(min) || !count(max))) {
          throw bad(whole ? "Give a minimum, a maximum or both, as whole numbers from 0, the minimum first."
              : "Give a minimum, a maximum or both, the minimum first.");
        }
        if (min != null) {
          out.put("min", min);
        }
        if (max != null) {
          out.put("max", max);
        }
      }
      case "fresh" -> {
        BigDecimal h = number(p, "hours");
        if (h == null || !count(h) || h.signum() == 0 || h.intValue() > 8760) {
          throw bad("Give the hours, from 1 to 8760.");
        }
        out.put("hours", h.intValue());
      }
      default -> { }
    }
    return out;
  }

  static void pattern(String r) {
    if (r.isEmpty() || r.length() > 300) {
      throw bad("Write a pattern of at most 300 characters.");
    }
    try {
      Pattern.compile(r);
    } catch (PatternSyntaxException e) {
      throw bad("The pattern is not a valid regular expression.");
    }
    String plain = r.replace("\\\\", "");  // an escaped backslash is no escape of what follows
    String bare = plain.replaceAll("\\\\.", "x").replaceAll("\\[[^\\]]*\\]", "x");  // escapes and classes are one character each
    if (ESCAPES.matcher(plain).find() || GROUPS.matcher(r).find() || POSSESSIVE.matcher(bare).find() || CLASSES.matcher(plain).find()) {
      throw bad("The pattern uses something the platform does not take. Use classes such as [0-9] and \\d, groups and repeats.");
    }
    if (NESTED.matcher(bare).find()) {
      throw bad("The pattern repeats a group that repeats inside: it could take too long on one value.");
    }
  }

  static void severity(String level, String check, String severity) {
    if (severity == null || !SEVERITIES.contains(severity)) {
      throw bad("Choose what a failure does.");
    }
    if (!"warn".equals(severity) && (!"repository".equals(level) || WHOLE.contains(check))) {
      throw ProblemException.badRequest("warn_only", "This check is measured over the whole table, so it only records its result.");
    }
  }

  /** The threshold, to one decimal; a check on the whole table passes or not, so its threshold is 100. */
  static BigDecimal threshold(String check, BigDecimal in) {
    if (TABLE.contains(check)) {
      return BigDecimal.valueOf(100);
    }
    if (in == null || in.compareTo(BigDecimal.valueOf(50)) < 0 || in.compareTo(BigDecimal.valueOf(100)) > 0) {
      throw bad("The threshold is from 50 to 100.");
    }
    return in.setScale(1, RoundingMode.HALF_UP);
  }

  /** Why another Data Steward approves this version, or null: every one (setting), it can hold records, or it asks for less than the platform. */
  static String approval(String approvalFor, String severity, BigDecimal threshold, double platform) {
    return "all".equals(approvalFor) ? "all" : "quarantine".equals(severity) ? "hold" : below(threshold, platform) ? "below" : null;
  }

  static boolean below(BigDecimal threshold, double platform) {
    return threshold.compareTo(BigDecimal.valueOf(platform)) < 0;
  }

  static ProblemException bad(String detail) {
    return ProblemException.badRequest("bad_test", detail);
  }

  private static boolean count(BigDecimal n) {
    return n == null || n.signum() >= 0 && n.stripTrailingZeros().scale() <= 0 && n.compareTo(BigDecimal.valueOf(1_000_000_000L)) <= 0;
  }

  private static String text(Map<String, Object> p, String k) {
    Object v = p.get(k);
    return v == null ? "" : v.toString().trim();
  }

  private static BigDecimal number(Map<String, Object> p, String k) {
    String v = text(p, k);
    try {
      return v.isEmpty() ? null : new BigDecimal(v);
    } catch (NumberFormatException e) {
      throw bad("Give numbers.");
    }
  }

  static List<String> columns(String column, Map<String, Object> params) {
    Object w = params.get("whenCol");
    return w == null || w.equals(column) ? List.of(column) : List.of(column, w.toString());
  }
}
