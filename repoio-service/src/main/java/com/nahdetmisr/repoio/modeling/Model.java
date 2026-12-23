package com.nahdetmisr.repoio.modeling;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

/**
 * A version of a repository's model. availableComparisons are the ones its attributes allow
 * (repoio_stream.model.comparisons_for); sourcePriority is the whole order: what the owner placed, then every other source
 * with a flow (openspec/changes/survivorship-per-attribute).
 */
public record Model(UUID id, UUID repositoryId, String domain, String name, String nameAr, String description,
    int version, String status, List<Catalogue.AttributeDef> attributes, List<String> required, List<String> comparisons,
    List<Catalogue.Comparison> availableComparisons, double autoMerge, double review, List<String> sourcePriority,
    String createdBy, OffsetDateTime createdAt, OffsetDateTime updatedAt, String publishedBy, OffsetDateTime publishedAt,
    MatchRules match, Survivorship survivorship) {

  /** What a client sends: on an update, what is left out stays as it is. */
  public record Input(UUID repositoryId, String name, String nameAr, String description,
      List<Catalogue.AttributeDef> attributes, List<String> required, List<String> comparisons, Double autoMerge,
      Double review, List<String> sourcePriority, MatchRules match, Survivorship survivorship) {}

  String title() {
    return name + " v" + version;
  }
}
