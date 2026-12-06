# Change · P1 trial: from sign-in to golden records, on a production-like VM

Author: Mohamed · Status: **approved 2026-12-06**. From the v0.5.10 trial: `p1_TEST.docx` (the scope) and
`مشاكل.docx` (the problems found). Target: M2 to M4, with the M9 C4C connection brought forward.

## Scope: the P1 journey

Everything on this path works, every button on it included. Data quality, match detection and user management
beyond what sign-in needs are out of P1.

1. **Sign in** with a local account (ADR-0026). Entra ID stays out of the trial.
2. **Welcome.** After every sign-in the console opens on Home with its welcome, never on the last page of the
   previous session.
3. **Data job.** The C4C connection is created and tested in **Connections** (no `.env` settings), then pulled from
   **Data jobs** (Run now or its schedule).
4. **Data table.** The pulled accounts show in Domain management → **Tables**.
5. **Repository.** Created in the domain, with owners from the users.
6. **Attributes.** Defined in **Models & rules** (ADR-0028) and published.
7. **Sync.** A **Data sync** flow maps the source fields and filters the records it takes. The filter is kept when
   the flow is deployed.
8. **Golden records** show the synced records as they are: no matching, no data quality checks.

## Decisions

1. **Four domains** (ADR-0029): customer, vendor, product, employee. Author and store are removed everywhere: the
   enum in `repoio-spec`, the service, the ingest API, the stream job, the console and the golden-record navigation.
2. **Connections from the console** (ADR-0030). A connection row holds its non-secret settings and a reference.
   The user name and password go to the secret store: **OpenBao** on the trial VM and Local Docker, **Azure Key
   Vault** in production, behind one interface (rule 13).
   - **Test** calls the source with the stored secret. Its result is the card's "Last check".
   - The pull reads the connection and its secret at run time. The `C4C_*` environment settings remain only as a
     fallback for a stack without a connection.
3. **Users created in the console get a password.** A user created from the Add user form or the Excel import gets
   a one-time temporary password. It is shown once to the Admin and must be changed at the first sign-in (ADR-0026
   §4, which the Add user form did not follow). The template gains `mobile`, and it marks which columns are
   required.
4. **Production-like VM.** The trial runs on an Oracle Cloud VM (8 OCPU, 48 GB) with Docker Compose and production
   settings:
   - `docker/compose/production.yml`.
   - No default passwords: the service refuses `admin` outside dev.
   - HTTPS at the edge.
   - Named volumes, and a nightly backup of Postgres and the lakehouse bucket.
   - Images pinned to the deployed commit (`sha-<commit>`, from `.github/workflows/deploy.yml`).
   - `scripts/oci/repoio-deploy.sh` is the script the workflow runs on the VM.
5. **Brand.** The photos are removed: the woman on the sign-in page and the photo on Home. The violet layered-glass
   pattern from the brand material takes their place.

## Problems to fix (مشاكل.docx)

| # | Problem | Where | Status |
|---|---------|-------|--------|
| 1 | The row action button of a run in the Data jobs list does nothing | Data jobs | Fixed: Stop, Run again, Pause / Resume and CSV export call Airflow through the service |
| 2 | Owner of a source table shows `undefined` | Tables | Fixed: the connection's creator, else the last uploader, else — |
| 3 | 1000 accounts, one edited → 1001: the count must stay 1000 (the edit is a new version, not a record) | Tables / golden | Explained and checked in the e2e (step 7b): raw keeps versions; golden stays one record per account |
| 4 | After leaving or signing in again, the console reopens the last page instead of the welcome | Shell | Fixed: sign-in and sign-out open the welcome page |
| 5 | The C4C card says the last check failed although the run succeeded | Connections | Fixed: the card shows the connection's last check (Validate or a pull), not an older failure |
| 6 | Access review and a user's history are not shown on the role or user page (they are in the audit log) | Users and roles | User history done; access review persistence is not built yet (deferred, stated in the report) |
| 7 | The manual user template lacks `mobile` and does not say which columns are required | Users | Fixed: mobile column, required headers coloured, a How to fill sheet |
| 8 | Names are shown twice on one line | Pickers and lists | Fixed: avatar initials instead of a second name |
| 9 | Choosing a team in the side panel does not filter the users list | Users | Fixed |
| 10 | Open user works only after Ctrl+Shift+R | Users | Fixed |
| 11 | Searching the columns of a source table keeps the total column count instead of the matches | Tables | Fixed |
| 12 | Manual users have no password | Users (decision 3) | Fixed: Create user returns a one-time temporary password; change required at first sign-in |
| 13 | The repository page lags after attributes are added | Repository | Fixed: draft attribute saves reload the model and mapping only, not the golden lists |
| 14 | Quarantine shows cases although no data quality tests exist | Quarantine | Explained: built-in hold rules (missing name or required attributes) quarantine records even with no tests |
| 15 | The Data sync filter is removed after deploy | Data sync | Fixed: filters saved with the flow (V12) and applied in staging |
| 16, 17 | Domains, and the golden records per domain, are the four of decision 1 | Everywhere | Done: ADR-0029, V10 |
| 18 | A short lag the first time each page opens | Console | Open: needs profiling on the VM; views and controllers are already preloaded |

## Acceptance

- CI trial, on an empty stack: sign in; create the C4C connection through the API with test credentials, which
  stay in OpenBao (none in Postgres); upload, then re-upload with one record changed: records stay equal, versions
  +1, golden records equal. Repository, attributes, a flow with a filter (the filter survives deploy), and golden
  records equal to the records the filter keeps. Only four domains are accepted.
- Console e2e (Arabic and English): every P1 page opens without errors. The Data jobs row menu opens. A new
  sign-in lands on Home.
- Users: a user created in the console signs in with the temporary password and must change it.
- `docker compose -f docker/compose/production.yml config` is valid, and the service refuses `admin` with
  `REPOIO_ENV=production`.
- Each problem in the table has a fix verified by a test or a recorded check, or a written explanation where it is
  not a defect.
