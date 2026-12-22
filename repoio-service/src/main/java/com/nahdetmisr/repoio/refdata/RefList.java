package com.nahdetmisr.repoio.refdata;

import java.time.OffsetDateTime;
import java.util.List;

/** A reference list (ADR-0017): what it is, where it applies and who approves its values. */
public record RefList(String code, String nameAr, String nameEn, String kind, String parentList, List<Level> levels,
    boolean leavesOnly, String origin, String owner, String backup, int version, OffsetDateTime updatedAt,
    List<Scope> scope, int approved, int retired, Batch open, List<String> children) {
  public record Level(String ar, String en) {}

  /** The list serves forms of this domain written to this system. */
  public record Scope(String domain, String system) {}

  /** A batch of proposed changes. */
  public record Batch(java.util.UUID id, String source, String fileName, String status, String proposedBy,
      OffsetDateTime proposedAt, String decidedBy, OffsetDateTime decidedAt, String note, int changes) {}

  boolean isTree() {
    return "levels".equals(kind);
  }

  /** How deep a value may sit. */
  int depth() {
    return isTree() ? levels.size() : 1;
  }

  List<String> systems() {
    return scope.stream().map(Scope::system).distinct().sorted().toList();
  }
}
