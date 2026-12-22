# What the code waits for from outside

Kept while the code of M5 to M9 is written (Mohamed, 2026-12-23: the code first, then we arrange these together). Nothing
here stops the work; each row is built, tested against a stand-in where there is one, and tried for real at the end.

| Needed | From | For | Until then |
|---|---|---|---|
| Entra ID app registration (tenant, client ID, secret or certificate, redirect address) | Company IT | M5 sign-in | an OpenID server in CI |
| Microsoft Graph permission to read users and teams, or SuccessFactors access | Company IT / HR | M5 user directory | Excel import |
| AKS cluster for staging, Azure Key Vault, a container registry, storage outside the cluster | Company IT | M6 | a small Kubernetes in CI |
| SMTP relay address and a sender | Company IT | M6 alerts, M10 broadcasts | a mail catcher in CI |
| SAP C4C test tenant with a user who may write | C4C admin | M9 write-back with the ETag | recorded shapes of its API, no write |
| SAP ERP and SQL Server test access | ERP and database admins | M9 connections | a SQL Server container for SQL Server; nothing for ERP |
| Two people with the Data Steward role | Mohamed | approving each other's work in the end-to-end trial | two test users in CI |
