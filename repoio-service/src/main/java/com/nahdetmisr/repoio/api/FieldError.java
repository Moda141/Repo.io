package com.nahdetmisr.repoio.api;

/** One field-level error, in English and Arabic (json/schema/api/fieldError.json). */
public record FieldError(String path, String rule, String message, String messageAr) {}
