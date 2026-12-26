# Review guide

A review answers one question: what in this change can hurt users, data or the next change? The reviewer is
somebody else when there is one; an author reviewing their own change says so on the pull request. The full checklist is [`.claude/skills/repoio-code-review/SKILL.md`](.claude/skills/repoio-code-review/SKILL.md);
people use it as well as agents.

## The reviewer

1. Reads the spec first, then the tests, then the code around the change.
2. Looks for, in this order: security and access, correctness of data, the architecture rules, speed, design, the
   console in both directions, missing tests, documents.
3. Proves a finding, by reproducing it or by naming the exact path, before reporting it. Says what was not reviewed.

| Level | Means | The change |
|---|---|---|
| Critical | data leaked or lost, or access without permission | does not go to `main` |
| Important | a wrong result or a broken function in real use | is fixed first |
| Medium | slow, fragile or untested | fixed now or written in the plan |
| Note | taste | the author decides |

## The author

Answers every comment: fixed, with the commit, or not, with the reason. Two who disagree ask the owner; the decision is
written down. The review's result is recorded on the pull request, except a security hole that is still open
([SECURITY.md](SECURITY.md)).
