package com.nahdetmisr.repoio.users;

import com.nahdetmisr.repoio.api.FieldError;
import com.nahdetmisr.repoio.api.ProblemException;
import com.nahdetmisr.repoio.api.Spreadsheets;
import com.nahdetmisr.repoio.auth.PasswordHasher;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * Users from the Excel template (ADR-0026): every row is validated before anything is created; rows with errors
 * are reported and never created. New accounts get no roles and a one-time temporary password.
 */
public class UserImporter {
  public static final List<String> COLUMNS = List.of("employee_id", "name_ar", "name_en", "email", "job_title_en",
      "job_title_ar", "team_id", "manager_email", "mobile");
  /** Columns a file may leave out; the others must be in the header (p1-trial: the template says which are required). */
  public static final Set<String> OPTIONAL = Set.of("manager_email", "mobile", "job_title_en", "job_title_ar", "team_id");
  /** Values every row must have: an employee ID, a name (Arabic or English) and the e-mail. */
  public static final List<String> REQUIRED = List.of("employee_id", "name_ar or name_en", "email");
  private static final Pattern MOBILE = Pattern.compile("^\\+?[0-9][0-9 \\-]{6,18}[0-9]$");
  private static final int MAX_ROWS = 5000;
  private static final Pattern EMAIL = Pattern.compile("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$");

  private final UserStore users;
  private final PasswordHasher hasher;

  public UserImporter(UserStore users, PasswordHasher hasher) {
    this.users = users;
    this.hasher = hasher;
  }

  public record RowResult(int line, String email, String status, List<FieldError> errors, UUID userId,
      String temporaryPassword) {}

  public record Report(boolean committed, int total, int valid, int invalid, List<RowResult> rows) {}

  public Report run(byte[] file, boolean excel, boolean commit, String byAdmin) {
    List<List<String>> table = excel ? Spreadsheets.readXlsx(file) : Spreadsheets.readCsv(file);
    if (table.isEmpty()) {
      throw ProblemException.badRequest("empty_file", "The file has no rows. Start from the template.");
    }
    List<String> head = table.get(0).stream().map(h -> h.trim().toLowerCase(Locale.ROOT)).toList();
    List<String> missing = COLUMNS.stream().filter(c -> !OPTIONAL.contains(c) && !head.contains(c)).toList();
    if (!missing.isEmpty()) {
      throw ProblemException.badRequest("missing_columns",
          "The file is missing these columns: " + String.join(", ", missing) + ". Start from the template.");
    }
    if (table.size() - 1 > MAX_ROWS) {
      throw ProblemException.badRequest("too_many_rows", "At most " + MAX_ROWS + " users per file.");
    }
    Set<String> existing = users.existingKeys();
    Set<String> seen = new HashSet<>();
    List<RowResult> results = new ArrayList<>();
    List<NewUser> toCreate = new ArrayList<>();
    List<Integer> toCreateIndex = new ArrayList<>();
    for (int i = 1; i < table.size(); i++) {
      List<String> r = table.get(i);
      if (r.stream().allMatch(String::isBlank)) {
        continue;
      }
      Map<String, String> v = new HashMap<>();
      for (int c = 0; c < head.size(); c++) {
        v.put(head.get(c), c < r.size() ? r.get(c).trim() : "");
      }
      int line = i + 1;
      String email = v.getOrDefault("email", "").toLowerCase(Locale.ROOT);
      String emp = v.getOrDefault("employee_id", "");
      List<FieldError> errs = check(v, email, emp, existing, seen);
      if (errs.isEmpty()) {
        toCreate.add(toUser(v, email, emp));
        toCreateIndex.add(results.size());
        results.add(new RowResult(line, email, "ready", List.of(), null, null));
      } else {
        results.add(new RowResult(line, email.isEmpty() ? null : email, "error", errs, null, null));
      }
    }
    if (commit && !toCreate.isEmpty()) {
      users.jdbi().useTransaction(h -> {
        for (int k = 0; k < toCreate.size(); k++) {
          NewUser n = toCreate.get(k);
          String temp = hasher.temporaryPassword();
          UUID id = users.create(h, n, "import", hasher.hash(temp), EnumSet.noneOf(com.nahdetmisr.repoio.auth.Role.class));
          users.audit(h, n.username(), id, "import", true, "imported by " + byAdmin, null);
          int idx = toCreateIndex.get(k);
          RowResult old = results.get(idx);
          results.set(idx, new RowResult(old.line(), old.email(), "created", List.of(), id, temp));
        }
      });
    }
    int valid = toCreate.size();
    return new Report(commit && valid > 0, results.size(), valid, results.size() - valid, results);
  }

  /** The checks of one row, for the import and for the Create user form alike. */
  private static List<FieldError> check(Map<String, String> v, String email, String emp, Set<String> existing, Set<String> seen) {
    List<FieldError> errs = new ArrayList<>();
    if (emp.isEmpty()) {
      errs.add(err("employee_id", "required", "Employee ID is required.", "رقم الموظف مطلوب."));
    }
    if (!EMAIL.matcher(email).matches()) {
      errs.add(err("email", "format", "Enter a valid e-mail address.", "اكتب بريدًا إلكترونيًا صحيحًا."));
    }
    if (!email.isEmpty() && (existing.contains(email) || !seen.add(email))) {
      errs.add(err("email", "duplicate", "This e-mail is already a user or appears twice in the file.",
          "هذا البريد مستخدم بالفعل أو مكرر في الملف."));
    }
    if (!emp.isEmpty() && (existing.contains("emp:" + emp) || !seen.add("emp:" + emp))) {
      errs.add(err("employee_id", "duplicate", "This employee ID already exists or appears twice in the file.",
          "رقم الموظف موجود بالفعل أو مكرر في الملف."));
    }
    errs.addAll(checkProfile(v));
    return errs;
  }

  /** The checks of the values that may change after creation (openspec/changes/user-lifecycle). */
  static List<FieldError> checkProfile(Map<String, String> v) {
    List<FieldError> errs = new ArrayList<>();
    if (v.getOrDefault("name_ar", "").isEmpty() && v.getOrDefault("name_en", "").isEmpty()) {
      errs.add(err("name_ar", "required", "Enter the name in Arabic or English.", "أدخل الاسم بالعربية أو الإنجليزية."));
    }
    String mgr = v.getOrDefault("manager_email", "");
    if (!mgr.isEmpty() && !EMAIL.matcher(mgr).matches()) {
      errs.add(err("manager_email", "format", "Enter a valid manager e-mail address.",
          "اكتب بريد المدير الإلكتروني بشكل صحيح."));
    }
    String mobile = v.getOrDefault("mobile", "");
    if (!mobile.isEmpty() && !MOBILE.matcher(mobile).matches()) {
      errs.add(err("mobile", "format", "Enter the mobile number with digits only (a leading + is allowed).",
          "اكتب رقم الموبايل بالأرقام فقط (يمكن أن يبدأ بـ +)."));
    }
    return errs;
  }

  static NewUser toUser(Map<String, String> v, String email, String emp) {
    return new NewUser(email, email, blankToNull(v.get("name_en")), blankToNull(v.get("name_ar")), emp,
        blankToNull(v.get("job_title_en")), blankToNull(v.get("job_title_ar")), blankToNull(v.get("team_id")),
        blankToNull(v.get("manager_email")), blankToNull(v.get("mobile")));
  }

  /**
   * One user from the Create user form (p1-trial): the same checks as an import row; the account gets a one-time
   * temporary password that must be changed at the first sign-in (ADR-0026 §4).
   */
  public RowResult createOne(Map<String, String> values, String byAdmin) {
    Map<String, String> v = new HashMap<>();
    values.forEach((k, x) -> v.put(k, x == null ? "" : x.trim()));
    String email = v.getOrDefault("email", "").toLowerCase(Locale.ROOT);
    String emp = v.getOrDefault("employee_id", "");
    List<FieldError> errs = check(v, email, emp, users.existingKeys(), new HashSet<>());
    if (!errs.isEmpty()) {
      return new RowResult(1, email.isEmpty() ? null : email, "error", errs, null, null);
    }
    NewUser n = toUser(v, email, emp);
    String temp = hasher.temporaryPassword();
    UUID id = users.jdbi().inTransaction(h -> {
      UUID created = users.create(h, n, "manual", hasher.hash(temp), EnumSet.noneOf(com.nahdetmisr.repoio.auth.Role.class));
      users.audit(h, n.username(), created, "create", true, "created by " + byAdmin, null);
      return created;
    });
    return new RowResult(1, email, "created", List.of(), id, temp);
  }

  private static FieldError err(String col, String rule, String en, String ar) {
    return new FieldError(col, rule, en, ar);
  }

  private static String blankToNull(String s) {
    return s == null || s.isBlank() ? null : s.trim();
  }
}
