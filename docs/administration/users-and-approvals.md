# Users and approvals

resoFlow is multi-user. Anyone who can reach the web interface can register, but a new account stays inactive until an administrator activates it.

## Approving and managing users

Administrators manage accounts in the **Admin Console**, reached from the shield icon on the dashboard. The actions are described in [Accounts and signing in](../user-guide/accounts.md#approving-accounts).

## Who can see what

- Each project belongs to the user who created it, and appears only in that user's dashboard and project list.
- Every project request is checked for ownership on the server. A superuser may open any project by its address.
- The file browser is limited to the data directory and the configured extra directories, whoever is signed in. See [Extra browsable directories](browse-roots.md).

## Sessions

Sign-in tokens are JSON Web Tokens signed with `SECRET_KEY` and valid for `ACCESS_TOKEN_EXPIRE_MINUTES` (default 1440, 24 hours). The installer generates `SECRET_KEY` once and keeps it across re-installs, so existing sessions survive updates. Changing it signs everyone out.

Deactivating a user takes effect on their next request.

## Recovering admin access

If no administrator can sign in, create or reset one on the server:

```bash
podman exec -it resoflow-api python create_superuser.py
```
