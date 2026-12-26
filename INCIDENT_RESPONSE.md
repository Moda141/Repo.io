# When something goes wrong

| Level | For example | Start |
|---|---|---|
| 1 | personal data seen by the wrong person, data lost, a password or key exposed | at once |
| 2 | users cannot sign in or work; records stopped flowing | at once |
| 3 | one function is wrong or slow, and there is a way around it | next working day |

## Steps

1. **Look, and write down the time.** System health in the console; on the server
   `docker compose -p repoio -f ~/repoio/docker/compose/production.yml ps`, and `logs --since 1h <service>`.
2. **Stop the harm** before looking for the cause:
   - an account misused: lock it in User management (its sessions end at once);
   - a connection's password exposed: change it in the source system, then in Connections;
   - wrong records arriving: pause the job in Data jobs; what is in raw stays;
   - a bad version: go back ([RELEASE.md](RELEASE.md)).
3. **Keep the evidence**: the logs, the audit log, the version. Do not delete, restart or clean up before that.
4. **Tell** the owner, with what is known and what is not. For personal data, the owner takes legal advice on who must be
   notified and by when.
5. **Repair** by the normal path of a fault ([CONTRIBUTING.md](CONTRIBUTING.md)). Lost data: restore
   ([RELEASE.md](RELEASE.md)).
6. **Learn**, within three working days: a note in `docs/incidents/<date>-<name>.md` with what happened, the times, the
   cause, why no test or alarm caught it, and what changes now. About the system, not about a person. No personal data and
   no open hole: the repository is public.

A level 1 report from outside comes in as [SECURITY.md](SECURITY.md) says.
