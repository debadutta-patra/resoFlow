# Known security risks

This page lists the weaknesses that remain in resoFlow, so that whoever runs a shared server can decide whether to accept them. It was last checked against the code on 22 December 2026. What resoFlow already protects against is in [Web server and network exposure](webserver-and-exposure.md) and [Multi-user setup and management](multi-user-setup.md).

**Severity** is for a multi-user server reachable by people you do not fully trust. On a personal machine bound to `127.0.0.1`, most of these do not matter.

| Severity | Meaning |
| --- | --- |
| High | Could expose every user's data or stop the service. Reduce it before opening the server. |
| Medium | Needs another failure, or affects one account or availability. |
| Low | Limited effect, or needs access an attacker rarely has. |

## Isolation between users

| Risk | Severity | What to do |
| --- | --- | --- |
| **The worker holds the service account's Podman socket.** That is the same power as the account itself. Users cannot run code in the worker by design, but a flaw there would expose everything the account can reach. | High | Run resoFlow under its own account with access only to the directories it needs. |
| **Grants are enforced by resoFlow, not by the operating system.** All requests and jobs run as one account, so a missed check in the code would cross between users. | High | Keep the service account's own permissions narrow. Mount source data read-only with `--extra-browse-root PATH:ro`. |
| **The `local` launcher has no sandbox.** It runs fits inside the worker, with access to every user's files. resoFlow chooses it with `RESOFLOW_LAUNCHER=local`, and also when no container setting is present. The installer's settings select `podman`. | High if used | Set `RESOFLOW_LAUNCHER=podman` explicitly on shared servers. |
| **All containers share one network and one settings file.** The web and database containers also receive `SECRET_KEY`, and any container in the pod can connect to Postgres and Redis if it has their passwords. | Medium | None without changing the deployment. |
| **Files can be swapped between check and use.** Run folders are checked for links leading outside the project before they are read, but some parsers then open files by name. Someone who can write to the folder at that exact moment could redirect a read. | Low | Do not give users write access on the host to directories that resoFlow serves. |
| **Single-user mode does not separate accounts.** The file browser is limited to the configured directories, but other routes accept any path the service can read, apart from a list of sensitive files. | High if shared | Use `--multi-user` whenever more than one person has an account. |
| **Raw data are read by NMRPipe and spex.** Both parse files that users supply. spex runs inside the API container, without its settings or passwords; the viewer reaches it only through resoFlow, for one finished run at a time and read-only. NMRPipe runs in a container without network that sees one run folder. Applies only with `RESOFLOW_ENABLE_PROCESSING=true`. | Low | Leave the feature off if you do not need it. |

## Accounts and sessions

| Risk | Severity | What to do |
| --- | --- | --- |
| **Password only.** There is no second factor, single sign-on or password reset by email. | Medium | Put the server behind a VPN or an authenticating proxy. |
| **An account can be blocked by someone else.** Ten wrong passwords in five minutes block sign-in to that account, so anyone who knows an email address can keep its owner out. Existing sessions keep working. | Medium | Look for `login_throttled` in the audit log and block the address at the HTTPS proxy. |
| **Sign-in tokens are in the browser's local storage.** A script injected into the page could read one. The content security policy limits this, but it allows `unsafe-eval`. | Medium | Shorten `ACCESS_TOKEN_EXPIRE_MINUTES`. New multi-user installs use 480 minutes; installs created earlier keep 1440. |
| **Administrators can reach any user's files indirectly.** They have no direct access, but can grant themselves a directory or reset a user's password and sign in as them. | Medium | Keep administrators few. Grants and sign-ins are in the audit log. |
| **Open registration reveals who has an account.** Registering an email address that exists fails; a new one succeeds. | Low | Install with `--disable-registration`. |
| **Login limits are kept in memory.** They reset when the API restarts and would not be shared if several API processes ran. The record of used download links resets too, so a link could be used again until it expires. | Low | Add a rate limit at the HTTPS proxy. |
| **Other users of the server machine can fake their address.** With the port on loopback, resoFlow believes the forwarded address, and any local user can connect to that port. This weakens the per-address limit and the address in the audit log, but not the per-account limit. | Low | Do not run resoFlow on a machine with untrusted local users. |

## Availability

| Risk | Severity | What to do |
| --- | --- | --- |
| **No limits per user.** resoFlow does not cap jobs, memory, processor time or disk. One user can fill the queue or the disk and stop everyone's work. This is a deliberate choice. | High | Watch disk and queue. Use a separate filesystem or quota for the data directory. |
| **The audit log is never trimmed.** Failed sign-ins add rows, including those from people without an account. | Low | Watch the size of the database. |

## Data and network

| Risk | Severity | What to do |
| --- | --- | --- |
| **`--lan` serves plain HTTP.** Passwords and tokens can be read by anyone on the network path. | High if used | Use an HTTPS proxy or a VPN. |
| **Nothing is encrypted on disk.** This covers the database, project files, settings and backups. Each backup contains `SECRET_KEY`, which lets its holder sign in as anyone. | Medium | Use an encrypted disk and restrict who can read `RESOFLOW_BACKUP_DIR`. |
| **Backups are incomplete by default.** They stay on the same machine and leave out project files. | Medium | Set `RESOFLOW_BACKUP_DIR` and `RESOFLOW_BACKUP_PROJECTS`, then try a restore. See [Backup, restore and uninstall](backup-and-restore.md). |
| **The audit log is not tamper-proof.** It lives in the same database as everything else, so whoever controls the service account can change it. | Medium | Copy backups to a machine that account cannot write to. |
| **Passwords can show in the process list.** This happens while a command given `--admin-password` or `users create --password` is running. | Low | Let the commands ask for the password. |
| **Structure downloads go to outside services.** Fetching a structure contacts RCSB or the AlphaFold database and reveals the identifier you asked for. | Low | Upload the file instead, or block outgoing traffic. |

## Software supply

| Risk | Severity | What to do |
| --- | --- | --- |
| **Pillow has an open vulnerability, CVE-2026-137940.** No fixed version existed on 22 December 2026. resoFlow does not open images with it directly; Matplotlib, Bokeh and others depend on it. CI skips this one advisory. | Low | Update when a fix is released, and remove the exception in `.github/workflows/ci.yml`. |
| **Security updates need a rebuild.** Base images are pinned, so fixes arrive only when the pins are updated and the images are built again. CI checks Python and npm packages weekly, but not the images. | Medium | Rebuild regularly. See [Updating resoFlow](updating.md). |
| **NMRPipe is downloaded when its image is built.** The build compares the files with checksums in `containers/images.env`, which were taken from the same site, so they show later changes but not a problem that existed then. | Low | Do not empty `NMRPIPE_SHA256SUMS`. |
| **CI uses third-party actions by version tag**, which their owners can move. | Low | Pin them to a commit. |

## Not yet tested

- A server on a real domain with real certificates.
- NMRbox, including its storage, sign-in and group systems.
- The hardened containers on macOS.
- Upgrading a real older install to these settings, and a complete fit started from the hardened worker.
- An independent security review or penetration test.

## Reporting a problem

The project has no private channel for security reports yet. Open an issue that asks for a contact, without describing the weakness.
