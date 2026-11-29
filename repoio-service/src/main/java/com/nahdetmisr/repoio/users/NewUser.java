package com.nahdetmisr.repoio.users;

/** Values of a user to create (from the Excel import or the bootstrap). */
public record NewUser(String username, String email, String displayName, String displayNameAr, String employeeId,
    String jobTitleEn, String jobTitleAr, String teamId, String managerEmail) {}
