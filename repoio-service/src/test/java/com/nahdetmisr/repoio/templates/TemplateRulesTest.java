package com.nahdetmisr.repoio.templates;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nahdetmisr.repoio.api.FieldError;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;

/** The rules of a template's version and of the values filled into it (openspec/changes/request-templates). */
class TemplateRulesTest {
  static final ModelView MODEL = new ModelView(Map.of("full_name", "name", "mobile_1", "phone", "state", "text", "email", "email"),
      Set.of("full_name", "state"), "full_name");
  static final TemplateCheck.Lists LISTS = code -> "GOV".equals(code) ? Set.of("01", "02") : null;

  static JsonNode body(String fields, String more) {
    try {
      return new ObjectMapper().readTree(("{'en':'New','ar':'جديد','target':'c4c','settings':{'matchCheck':true,'matchFields':['full_name']},"
          + "'sections':[{'id':'s1','fields':[" + fields + "]}]" + more + "}").replace('\'', '"'));
    } catch (java.io.IOException e) {
      throw new IllegalStateException(e);
    }
  }

  static List<String> check(String type, String fields, String more) {
    return TemplateCheck.run(type, body(fields, more), MODEL, LISTS).stream().map(e -> e.path() + "/" + e.rule()).toList();
  }

  static final String GOOD = "{'path':'full_name'},{'path':'state','list':'GOV'},{'path':'mobile_1','cond':{'effect':'require','field':'state','op':'eq','value':'01'}}";

  @Test
  void aTemplateFitsTheModelAndTheLists() {
    assertThat(check("create", GOOD, "")).isEmpty();
    assertThat(check("create", "{'path':'full_name'}", "")).containsExactly("state/missingRequired");
    assertThat(check("change", "{'path':'mobile_1'}", ",'settings':{}")).isEmpty();
    assertThat(check("change", "{'path':'sales_area'},{'path':'mobile_1'},{'path':'mobile_1'}", ",'settings':{}")).containsExactly("mobile_1/repeated", "sales_area/unknown");
    assertThat(check("change", "{'path':'state','list':'NOPE'},{'path':'email','def':'x','list':'GOV'}", ",'settings':{}")).containsExactly("state/list", "email/default");
    assertThat(check("create", GOOD.replace("'path':'full_name'", "'path':'full_name','cond':{'effect':'show','field':'state','op':'filled'}"), ""))
        .containsExactly("full_name/hiddenRequired");
    assertThat(check("status", "{'path':'c:why','required':true}", ",'customFields':[{'key':'why','type':'text'}],'settings':{}")).isEmpty();
    assertThat(check("status", "{'path':'state'}", ",'settings':{}")).containsExactly("sections/status");
  }

  static List<String> values(String type, String fields, String more, Map<String, String> v) {
    return RequestCheck.run(type, new Layout(body(fields, more)), MODEL, v, LISTS).stream().map(e -> e.path() + "/" + e.rule()).toList();
  }

  @Test
  void valuesFitTheTemplate() {
    assertThat(values("create", GOOD, "", Map.of("full_name", "منى", "state", "02"))).isEmpty();
    // required by the model, by a condition that holds, outside the list, badly formed, not on the form
    assertThat(values("create", GOOD, "", Map.of("state", "01"))).containsExactly("full_name/required", "mobile_1/required");
    assertThat(values("create", GOOD, "", Map.of("full_name", "منى", "state", "9", "email", "a@b.co"))).containsExactly("email/notOnForm", "state/list");
    assertThat(values("change", "{'path':'mobile_1'},{'path':'state','list':'GOV'}", "", Map.of("mobile_1", "12"))).containsExactly("mobile_1/format");
    // a change sends what differs: a required attribute may be absent, never emptied
    assertThat(values("change", GOOD, "", Map.of("mobile_1", "01001234567"))).isEmpty();
    assertThat(values("change", GOOD.replace("'full_name'", "'full_name','required':true"), "", Map.of("full_name", " "))).containsExactly("full_name/required");
  }

  @Test
  void valuesCompareAsMasteringNormalisesThem() {
    assertThat(Normalise.phone("٠١٠٠ ١٢٣ ٤٥٦٧")).isEqualTo("+201001234567");
    assertThat(List.of(Normalise.phone("00201001234567"), Normalise.phone("1001234567"), Normalise.phone("+20 100 123 4567"))).containsOnly("+201001234567");
    assertThat(Normalise.name("  أحمدُ  عِليّ-محمَّد ")).isEqualTo("احمد علي محمد");
    assertThat(Normalise.name("مدرسة الهدى")).isEqualTo("مدرسه الهدي");
  }

  @Test
  void aFieldErrorNamesTheField() {
    FieldError e = TemplateCheck.run("create", body("{'path':'full_name'}", ""), MODEL, LISTS).get(0);
    assertThat(e.message()).isNotBlank();
    assertThat(e.messageAr()).isNotBlank();
  }
}
