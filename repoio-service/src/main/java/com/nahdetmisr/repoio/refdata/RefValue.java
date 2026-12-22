package com.nahdetmisr.repoio.refdata;

import java.util.List;
import java.util.Map;

/** A value of a list. systems: where it is valid, empty for every system of the list; codes: its code in a system where it differs. */
public record RefValue(String code, String nameAr, String nameEn, int level, List<String> parents, List<String> systems,
    Map<String, String> codes, boolean retired) {
  boolean sameAs(RefValue o) {
    return equals(o);
  }
}
