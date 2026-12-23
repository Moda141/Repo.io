package com.nahdetmisr.repoio.stewardship;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/** A WHERE clause with its parameters, in order. */
record Filter(String where, List<Object> params) {
  Filter and(String more, List<String> values) {
    List<Object> p = new ArrayList<>(params);
    p.addAll(values);
    return new Filter(where + more, p);
  }

  static String placeholders(int n) {
    return String.join(", ", Collections.nCopies(n, "?"));
  }
}
