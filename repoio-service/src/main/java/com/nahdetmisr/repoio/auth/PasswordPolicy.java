package com.nahdetmisr.repoio.auth;

import com.nahdetmisr.repoio.api.FieldError;
import java.util.Optional;

/** Password rules of ADR-0026: at least 12 characters, letters and numbers, not the current one, not the user name. */
public final class PasswordPolicy {
  public static final int MIN_LENGTH = 12;

  private PasswordPolicy() {}

  public static Optional<FieldError> check(String next, String current, String username) {
    if (next == null || next.length() < MIN_LENGTH || next.chars().noneMatch(Character::isLetter)
        || next.chars().noneMatch(Character::isDigit)) {
      return Optional.of(new FieldError("$.newPassword", "policy",
          "At least 12 characters, with letters and numbers.",
          "12 حرفًا على الأقل، بها حروف وأرقام."));
    }
    if (next.equals(current)) {
      return Optional.of(new FieldError("$.newPassword", "different",
          "The new password must differ from the current one.",
          "يجب أن تختلف كلمة المرور الجديدة عن الحالية."));
    }
    if (username != null && next.toLowerCase().contains(username.toLowerCase())) {
      return Optional.of(new FieldError("$.newPassword", "username",
          "The password must not contain the user name.",
          "يجب ألا تحتوي كلمة المرور على اسم المستخدم."));
    }
    return Optional.empty();
  }

  /** Bootstrap passwords outside dev must be strong: never "admin", at least 12 characters. */
  public static boolean strongEnoughForProduction(String p) {
    return p != null && p.length() >= MIN_LENGTH && !p.equalsIgnoreCase("admin");
  }
}
