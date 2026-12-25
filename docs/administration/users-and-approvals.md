# Users and approvals

resoFlow is multi-user. Anyone who can reach the web interface can register, but a new account stays inactive until an administrator activates it.

## Approving and managing users

Administrators manage accounts in the **Admin Console**, reached from the shield icon on the dashboard. The actions are described in [Accounts and signing in](../user-guide/accounts.md#approving-accounts).

## Who can see what

- Each project belongs to the user who created it, and appears only in that user's dashboard and project list.
- Every project request is checked for ownership on the server.
  - In `single_user` mode (`RESOFLOW_PATH_SCOPING_MODE=single_user`, default for workstation installs), a superuser may open any project by its address and the file browser serves the process-wide data directory plus configured extra directories (see [Extra browsable directories](browse-roots.md)).
  - In `multi_user` mode (`RESOFLOW_PATH_SCOPING_MODE=multi_user`), every user can browse, read, write, create projects in, import from, analyze, export, or delete **only** directories explicitly granted to their account or a path group they belong to. Superusers are strictly control-plane administrators (managing users, principals, path grants, groups, and audit logs in the **Admin Console** or via `python -m app.cli`) and have **no** dataplane bypass to another user's projects or ungranted directories.
- Revoking a path grant or deactivating a user takes effect immediately on subsequent API requests, signed export downloads, and queued Celery tasks.

## Sessions

Sign-in tokens are JSON Web Tokens signed with `SECRET_KEY` and valid for `ACCESS_TOKEN_EXPIRE_MINUTES` (default 1440, 24 hours). The installer generates `SECRET_KEY` once and keeps it across re-installs, so existing sessions survive updates. Changing it signs everyone out.

Signing out ends all sessions of that user. Deactivating a user takes effect on their next request.

## Recovering admin access

If no administrator can sign in, create or reset one on the server:

```bash
podman exec -it resoflow-api python create_superuser.py
```
