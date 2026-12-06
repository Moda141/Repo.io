package com.nahdetmisr.repoio.users;

/** Values of a user to create (from the Excel import, the Create user form or the bootstrap). */
public record NewUser(String username, String email, String displayName, String displayNameAr, String employeeId,
    String jobTitleEn, String jobTitleAr, String teamId, String managerEmail, String mobile) {}
