package com.nahdetmisr.repoio.ui;

import com.nahdetmisr.repoio.auth.Role;
import com.nahdetmisr.repoio.auth.UserPrincipal;
import jakarta.annotation.security.PermitAll;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.SecurityContext;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * The console pages a person can use (docs/ui-pages.md §Shell): a page whose APIs refuse the person is not offered. This
 * decides what the menu shows; what a page may read stays the decision of its own APIs.
 */
@Path("/api/v1/navigation")
@Produces(MediaType.APPLICATION_JSON)
@PermitAll
public class NavigationResource {
  private static final Map<String, Role> PAGES = new LinkedHashMap<>();

  static {
    // null: everyone signed in; a role is the least one the page's APIs take (an administrator has them all)
    for (String p : List.of("home", "feeds", "awaitingApproval", "myRepo", "myRequests", "domains", "goldenCustomers", "goldenVendors",
        "goldenProducts", "goldenEmployees", "relationshipsList", "relationshipBuilder", "openChangeRequests", "templatesCatalog",
        "ontologyExplorer", "workflowsList", "reports", "broadcasts")) {
      PAGES.put(p, null);
    }
    for (String p : List.of("templateAuthoring", "referenceData", "testCases", "alerts", "matchDetection", "quarantine", "modelsRules",
        "newWorkflow", "connections", "dataSync", "dataJobs")) {
      PAGES.put(p, Role.STEWARD);
    }
    for (String p : List.of("users", "rolesAccess", "systemConfiguration", "announcements", "auditLog", "apiManagement")) {
      PAGES.put(p, Role.ADMIN);
    }
  }

  /** The keys of the pages, as model/navigation.json of the console names them. */
  @GET
  public List<String> pages(@Context SecurityContext sc) {
    UserPrincipal me = (UserPrincipal) sc.getUserPrincipal();
    return PAGES.entrySet().stream().filter(e -> e.getValue() == null || me.has(e.getValue())).map(Map.Entry::getKey).toList();
  }
}
