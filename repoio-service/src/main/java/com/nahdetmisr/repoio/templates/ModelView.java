package com.nahdetmisr.repoio.templates;

import com.nahdetmisr.repoio.modeling.Catalogue;
import com.nahdetmisr.repoio.modeling.ModelAttributes;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;

/** What templates and requests need to know of a repository's published model: attribute types, required names, the name. */
record ModelView(Map<String, String> types, Set<String> required, String nameAttribute) {
  static ModelView of(ModelAttributes.Published p) {
    Map<String, String> types = new LinkedHashMap<>();
    p.attributes().forEach(a -> types.put(a.name(), a.type()));
    String name = Catalogue.nameAttribute(p.attributes());
    Set<String> required = new LinkedHashSet<>(p.required());
    if (name != null) {
      required.add(name);
    }
    required.retainAll(types.keySet());
    return new ModelView(types, required, name);
  }
}
