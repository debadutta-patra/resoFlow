# Accounts and signing in

Every resoFlow user has an account. New accounts stay inactive until an administrator approves them, so one person's account cannot be used to reach another person's data.

## Registering

1. On the sign-in page, choose **Create an account**.
2. Enter your full name, email address and a password.
3. resoFlow shows a "pending administrative approval" message. You cannot sign in until an administrator activates the account.

## Signing in

Sign in with your email address and password. Sessions last 24 hours by default (`ACCESS_TOKEN_EXPIRE_MINUTES`), after which you sign in again.

Use the theme toggle in the top corner to switch between light and dark mode. The choice is remembered per browser.

!!! example "Screenshot placeholder · `accounts-sign-in`"
    The sign-in page with the **Create an account** link and the theme toggle visible.
    Save as `assets/screens/accounts-sign-in-light.png` and `-dark.png`.

## Approving accounts

Administrators (superusers) see an **Admin Console** link, a shield icon, on the dashboard. It lists every registered user with these actions:

| Action | Effect |
| --- | --- |
| **Activate** / **Deactivate** | Approve a pending account, or revoke access. Deactivation applies on the user's next request, not only at their next sign-in. |
| **Make Admin** / **Revoke Admin** | Grant or remove superuser rights. |
| **Password** | Set a new password for the user. |
| **Delete** | Remove the account permanently. |

You cannot change your own superuser status, deactivate yourself or delete yourself, so an administrator cannot lock themselves out.

!!! example "Screenshot placeholder · `accounts-admin-console`"
    The **Admin Console** with one active user, one pending user, and the action buttons.
    Save as `assets/screens/accounts-admin-console-light.png` and `-dark.png`.

## The first administrator

The installer can create the first administrator. If it did not, create one on the server:

```bash
podman exec -it resoflow-api python create_superuser.py
```

In a development setup, run `uv run python create_superuser.py` from `backend/`.

## Data visibility

Each project belongs to the user who created it, and only that user sees it in their dashboard and project list. Administrators are the one exception: the server lets a superuser open any project by its address, for support.
