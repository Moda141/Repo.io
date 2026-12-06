package com.nahdetmisr.repoio.users;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.nahdetmisr.repoio.auth.Role;
import java.time.OffsetDateTime;
import java.util.Set;
import java.util.UUID;

/** A user of the console (control plane). The password hash never leaves the service. */
public record User(UUID id, String username, String email, String displayName, String displayNameAr,
    String employeeId, String jobTitleEn, String jobTitleAr, String teamId, String managerEmail, String mobile,
    String source, @JsonIgnore String passwordHash, boolean mustChangePassword, boolean active,
    OffsetDateTime lastSignInAt, Set<Role> roles) {}
