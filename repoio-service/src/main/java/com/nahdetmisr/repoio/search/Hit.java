package com.nahdetmisr.repoio.search;

import java.time.OffsetDateTime;
import java.util.List;

/** One result: enough to recognise an object and open its page, sensitive values already masked. */
public record Hit(String type, String id, String titleEn, String titleAr, String domain, String source, String owner, String status, String detail,
    Double quality, List<String> phones, List<String> sourceKeys, OffsetDateTime updated, double score) {}
