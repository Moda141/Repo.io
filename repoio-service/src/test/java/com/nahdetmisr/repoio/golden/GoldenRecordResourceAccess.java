package com.nahdetmisr.repoio.golden;

import com.fasterxml.jackson.databind.node.TextNode;

/** Test access to the package-private masking rule. */
public final class GoldenRecordResourceAccess {
  private GoldenRecordResourceAccess() {}

  public static String mask(String value, String classification, boolean privileged) {
    return GoldenRecordResource.mask(TextNode.valueOf(value), classification, privileged).asText();
  }
}
