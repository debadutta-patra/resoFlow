# Accounts and signing in

Every resoFlow user has an account. New accounts stay inactive until an administrator approves them, so one person's account cannot be used to reach another person's data.

## Registering

1. On the sign-in page, choose **Create an account**.
2. Enter your full name, email address and a password.
3. resoFlow shows a "pending administrative approval" message. You cannot sign in until an administrator activates the account.

## Signing in

Sign in with your email address and password. A session lasts as long as your administrator set it to, usually 8 or 24 hours. When it ends while a page is open, resoFlow asks for your password over the page: unsaved changes are kept, and a save that was waiting is finished. After ten wrong passwords in five minutes, wait a few minutes before trying again.

Use the theme toggle in the top corner to switch between light and dark mode. Until you choose, the app follows the theme of your system. A choice that differs from the system is remembered per browser; switch back to follow the system again.

## Signing out

Choose the sign-out icon in the top bar. This ends all your sessions, including those in other browsers.

## Changing your password

Choose the key icon in the top bar. Enter your current password and a new one of at least 8 characters. Your other sessions are signed out; the one you are using stays signed in.

![The sign-in page with the Create an account link and the theme button](../assets/screens/accounts-sign-in-light.png#only-light)
![The sign-in page with the Create an account link and the theme button](../assets/screens/accounts-sign-in-dark.png#only-dark)

## Approving accounts

Administrators (superusers) see an **Admin Console** link, a shield icon, on the dashboard. It lists every registered user with these actions:

| Action | Effect |
| --- | --- |
| **Activate** / **Deactivate** | Approve a pending account, or revoke access. Deactivation applies on the user's next request, not only at their next sign-in. |
| **Make Admin** / **Revoke Admin** | Grant or remove superuser rights. |
| **Password** | Set a new password for the user and sign them out everywhere. |
| **Delete** | Remove the account permanently. |

You cannot change your own superuser status, deactivate yourself or delete yourself, so an administrator cannot lock themselves out.

![Platform Administration with an active user and one waiting for activation](../assets/screens/accounts-admin-console-light.png#only-light)
![Platform Administration with an active user and one waiting for activation](../assets/screens/accounts-admin-console-dark.png#only-dark)

## The first administrator

The installer can create the first administrator. If it did not, create one on the server:

```bash
podman exec -it resoflow-api python create_superuser.py
```

In a development setup, run `uv run python create_superuser.py` from `backend/`.

## Data visibility

Each project belongs to the user who created it, and only that user sees it in their dashboard and project list. Administrators are the one exception: the server lets a superuser open any project by its address, for support.
