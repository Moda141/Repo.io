package com.nahdetmisr.repoio.users;

import com.nahdetmisr.repoio.api.FieldError;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/** A correction of a user's profile, checked as at creation (openspec/changes/user-lifecycle). */
final class UserProfile {
  /** The values to keep, the names of the fields that differ (never their values: they are personal), and what is wrong. */
  record Change(NewUser values, List<String> changed, List<FieldError> errors) {}

  private UserProfile() {}

  /** A field left out of the body keeps its value; an empty one is cleared. */
  static Change of(User u, Map<String, String> body) {
    Map<String, String> now = values(u);
    Map<String, String> next = new HashMap<>(now);
    now.keySet().stream().filter(body::containsKey).forEach(k -> next.put(k, Objects.requireNonNullElse(body.get(k), "").trim()));
    List<String> changed = new ArrayList<>(now.keySet().stream().filter(k -> !now.get(k).equals(next.get(k))).sorted().toList());
    return new Change(UserImporter.toUser(next, u.email(), u.employeeId()), changed, UserImporter.checkProfile(next));
  }

  private static Map<String, String> values(User u) {
    Map<String, String> v = new HashMap<>();
    v.put("name_en", text(u.displayName()));
    v.put("name_ar", text(u.displayNameAr()));
    v.put("job_title_en", text(u.jobTitleEn()));
    v.put("job_title_ar", text(u.jobTitleAr()));
    v.put("team_id", text(u.teamId()));
    v.put("manager_email", text(u.managerEmail()));
    v.put("mobile", text(u.mobile()));
    return v;
  }

  private static String text(String s) {
    return s == null ? "" : s;
  }
}
