package com.nahdetmisr.repoio.api;

import jakarta.annotation.Priority;
import jakarta.ws.rs.Priorities;
import jakarta.ws.rs.container.ContainerRequestContext;
import jakarta.ws.rs.container.ContainerRequestFilter;
import jakarta.ws.rs.container.ContainerResponseContext;
import jakarta.ws.rs.container.ContainerResponseFilter;
import jakarta.ws.rs.container.PreMatching;

/** Adds Server-Timing to every response (openspec/changes/performance-baseline, KPI S12). */
@PreMatching
@Priority(Priorities.AUTHENTICATION - 100)
public class ServerTimingFilter implements ContainerRequestFilter, ContainerResponseFilter {
  @Override
  public void filter(ContainerRequestContext request) {
    Timing.begin();
  }

  @Override
  public void filter(ContainerRequestContext request, ContainerResponseContext response) {
    Timing t = Timing.end();
    if (t != null) {
      response.getHeaders().putSingle("Server-Timing", t.header());
    }
  }
}
