# Web server and network exposure

By default, resoFlow binds strictly to `127.0.0.1:8080` so it is reachable only from the machine it runs on. This page explains how to serve resoFlow over a **local area network (LAN)** or expose it safely to the **public web** over HTTPS.

## Web server architecture

```mermaid
graph LR
    Browser["Browser (HTTPS)"] --> Proxy["Outer TLS Reverse Proxy<br/>(Caddy / Nginx / Apache)<br/>:443 & :80"]
    Proxy -->|"HTTP on 127.0.0.1:8080"| Web["resoflow-web (Caddy)<br/>SPA · /docs · gzip/zstd · security headers"]
    Web -->|"/api/*, /auth/*"| API["resoflow-api (Uvicorn/FastAPI)<br/>--proxy-headers · rate limits · JWT"]
    API --> PG[("Postgres<br/>pod-internal")]
    API --> Redis[("Redis<br/>pod-internal")]
    Redis --> Worker["resoflow-worker (Celery)"]
```

Built-in web server protections:

- **Single ingress port & internal auth:** only `resoflow-web` (`WEB_PORT`, default `8080`) is published on the host. PostgreSQL (`5432`) and Redis (`6379`, authenticated with `REDIS_PASSWORD`) are never published outside the Podman pod.
- **Compression, CSP & security headers:** [Caddyfile](https://github.com/debadutta-patra/resoFlow/blob/main/containers/Caddyfile) enables `zstd`/`gzip` compression, caps request bodies at `105MB`, strips the `Server` header, sets `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`, and `Permissions-Policy`. The content policy also stops forms from being sent to another site.
- **Login limits:** sign-in, registration and password changes are limited per client address (`RESOFLOW_AUTH_RATE_LIMIT_PER_MIN`, default `30`/min). Ten wrong passwords for one account within five minutes also block that account until the oldest is five minutes old, whichever addresses they came from. Unknown addresses take as long to refuse as wrong passwords, so timing does not reveal who has an account.
- **Verified client addresses:** when the port is published on loopback only, `resoflow-web` believes the `X-Forwarded-For` sent by the HTTPS proxy on the same machine and passes the API one verified address. With `--lan` or `--bind` it ignores the header, because anyone could send it. The installer decides this through `RESOFLOW_TRUST_LOCAL_PROXY`.
- **Reduced container privileges:** every container runs with `--cap-drop=ALL` and `no-new-privileges`. The databases and the web proxy get back only the few capabilities they need to start.
- **Session revocation & password policy:** passwords require 8–72 UTF-8 bytes; signing out (`POST /auth/logout`), changing or resetting a user's password, or deactivating an account immediately revokes all previously issued JWTs via `users.token_version`.
- **Minimal liveness probe & disabled public OpenAPI:** `GET /api/health` returns `{"status": "ok"}` without exposing internal configuration, and the installer sets `RESOFLOW_ENABLE_API_DOCS=false` to disable `/api/docs`, `/api/redoc`, and `/openapi.json` in production.
- **Sandboxed compute & report rendering:** ephemeral ChemEx containers run with `--network=none --cap-drop=ALL --security-opt=no-new-privileges`, `.npz` loading uses `allow_pickle=False`, HTML report previews run in a script-disabled `<iframe>`, and WeasyPrint restricts URL fetching to embedded images and local report assets.
- **Host header & registration controls:** `RESOFLOW_TRUSTED_HOSTS` restricts accepted `Host` headers, and `RESOFLOW_ALLOW_REGISTRATION=false` disables open self-registration.

---

## Option A — Expose on a Local Area Network (LAN / lab subnet)

Use this when resoFlow is only reachable inside a trusted lab subnet or institutional VPN.

### 1. Install or reconfigure with `--lan` (or `--bind`)

For a shared lab server, combine `--lan` with `--multi-user`:

```bash
./deploy/install.sh -y \
  --multi-user \
  --lan \
  --port 8080 \
  --data-dir /srv/resoflow/workspaces \
  --admin-email admin@yourlab.edu \
  --admin-password 'change-me'
```

To bind to a specific interface IP instead of all interfaces (`0.0.0.0`), pass `--bind 192.168.1.50`.

### 2. Restrict the host firewall to your lab subnet

=== "ufw (Ubuntu / Debian)"

    ```bash
    # Replace 192.168.1.0/24 with your lab subnet
    sudo ufw allow from 192.168.1.0/24 to any port 8080 proto tcp
    sudo ufw deny 8080/tcp
    sudo ufw reload
    ```

=== "firewalld (RHEL / Rocky / Fedora)"

    ```bash
    sudo firewall-cmd --permanent --add-rich-rule='rule family="ipv4" source address="192.168.1.0/24" port protocol="tcp" port="8080" accept'
    sudo firewall-cmd --reload
    ```

### 3. Verify LAN reachability

From another machine on the lab network:

```bash
curl -s http://<server-lan-ip>:8080/api/health
```

!!! warning "Plain HTTP on LAN"
    Direct `--lan` exposure serves plain HTTP (passwords and JWT tokens are unencrypted on the wire). If your campus network is shared outside your lab, either access resoFlow over a VPN (such as Tailscale or WireGuard) or put an HTTPS reverse proxy in front of `127.0.0.1:8080` as shown in Option B.

---

## Option B — Expose to the Public Web over HTTPS

Never publish `resoflow-web` directly on port 80/443 without TLS. Instead:

1. Keep resoFlow bound to **`127.0.0.1:8080`** (do **not** pass `--lan`).
2. Run a system-level **HTTPS reverse proxy** (Caddy, Nginx, or Apache) on ports `80` and `443` terminating TLS and forwarding to `http://127.0.0.1:8080`.

### 1. Install resoFlow for public web serving

```bash
./deploy/install.sh -y \
  --multi-user \
  --port 8080 \
  --public-url https://resoflow.yourlab.edu \
  --disable-registration \
  --data-dir /srv/resoflow/workspaces \
  --admin-email admin@yourlab.edu \
  --admin-password 'change-this-strong-password'
```

`--public-url` turns on multi-user mode by itself; `--multi-user` is spelled out here for clarity. What these flags configure in `~/.config/resoflow/resoflow.env`:

- `RESOFLOW_PATH_SCOPING_MODE=multi_user` — strict per-user filesystem isolation.
- `CORS_ORIGINS=https://resoflow.yourlab.edu,http://localhost:8080,http://127.0.0.1:8080` — locks CORS to your domain.
- `RESOFLOW_TRUSTED_HOSTS=resoflow.yourlab.edu,localhost,127.0.0.1` — rejects unexpected `Host` headers.
- `RESOFLOW_ALLOW_REGISTRATION=false` — disables public signup; admins create accounts via `resoflow cli users create` (omit `--disable-registration` if you want self-registration with admin approval).
- `RESOFLOW_AUTH_RATE_LIMIT_PER_MIN=30` and `FORWARDED_ALLOW_IPS=127.0.0.1`.

Ensure rootless Podman stays running across reboots:

```bash
sudo loginctl enable-linger resoflow
```

### 2. Configure DNS and firewall

1. Create an `A` (and optionally `AAAA`) DNS record pointing `resoflow.yourlab.edu` to your server's public IP.
2. Open only SSH (`22`), HTTP (`80`, for ACME/redirect), and HTTPS (`443`). Keep `8080`, `8000`, `5432`, and `6379` closed externally:

=== "ufw"

    ```bash
    sudo ufw allow 80/tcp
    sudo ufw allow 443/tcp
    sudo ufw deny 8080/tcp
    sudo ufw reload
    ```

=== "firewalld"

    ```bash
    sudo firewall-cmd --permanent --add-service=http
    sudo firewall-cmd --permanent --add-service=https
    sudo firewall-cmd --reload
    ```

### 3. Configure the HTTPS reverse proxy

Choose one of the following outer reverse proxies:

Whichever you choose, it must run on the same machine as resoFlow and send the client's address in `X-Forwarded-For`. Caddy and Apache do this without configuration.

=== "Caddy (recommended — automatic Let's Encrypt HTTPS)"

    Install system Caddy (`sudo apt install caddy` or `sudo dnf install caddy`) and configure `/etc/caddy/Caddyfile`:

    ```caddyfile
    resoflow.yourlab.edu {
        header Strict-Transport-Security "max-age=31536000; includeSubDomains"

        request_body {
            max_size 150MB
        }

        reverse_proxy 127.0.0.1:8080 {
            flush_interval -1
        }
    }
    ```

    Reload Caddy:

    ```bash
    sudo systemctl enable --now caddy
    sudo systemctl reload caddy
    ```

=== "Nginx + Certbot"

    Install Nginx and Certbot (`sudo apt install nginx certbot python3-certbot-nginx`) and create `/etc/nginx/sites-available/resoflow`:

    ```nginx
    limit_req_zone $binary_remote_addr zone=resoflow_auth:10m rate=10r/m;

    server {
        listen 80;
        listen [::]:80;
        server_name resoflow.yourlab.edu;

        location / {
            return 301 https://$host$request_uri;
        }
    }

    server {
        listen 443 ssl http2;
        listen [::]:443 ssl http2;
        server_name resoflow.yourlab.edu;

        ssl_certificate     /etc/letsencrypt/live/resoflow.yourlab.edu/fullchain.pem;
        ssl_certificate_key /etc/letsencrypt/live/resoflow.yourlab.edu/privkey.pem;
        ssl_protocols       TLSv1.2 TLSv1.3;

        add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;

        # Support large PDB/mmCIF structure uploads (up to 100 MB) and long-running report/ZIP streams
        client_max_body_size 150m;
        proxy_read_timeout   600s;
        proxy_send_timeout   600s;

        location ~ ^/(api/)?auth/(login|register)$ {
            limit_req zone=resoflow_auth burst=10 nodelay;
            proxy_pass http://127.0.0.1:8080;
            proxy_http_version 1.1;
            proxy_set_header Host              $host;
            proxy_set_header X-Real-IP         $remote_addr;
            proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
            proxy_set_header X-Forwarded-Proto $scheme;
        }

        location / {
            proxy_pass http://127.0.0.1:8080;
            proxy_http_version 1.1;
            proxy_buffering off;
            proxy_set_header Host              $host;
            proxy_set_header X-Real-IP         $remote_addr;
            proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
            proxy_set_header X-Forwarded-Proto $scheme;
        }
    }
    ```

    Obtain the certificate and enable the site:

    ```bash
    sudo ln -s /etc/nginx/sites-available/resoflow /etc/nginx/sites-enabled/
    sudo certbot --nginx -d resoflow.yourlab.edu
    sudo nginx -t && sudo systemctl reload nginx
    ```

=== "Apache httpd"

    Enable `proxy`, `proxy_http`, `headers`, and `ssl` modules, then configure `/etc/apache2/sites-available/resoflow-ssl.conf`:

    ```apache
    <VirtualHost *:443>
        ServerName resoflow.yourlab.edu

        SSLEngine on
        SSLCertificateFile    /etc/letsencrypt/live/resoflow.yourlab.edu/fullchain.pem
        SSLCertificateKeyFile /etc/letsencrypt/live/resoflow.yourlab.edu/privkey.pem

        Header always set Strict-Transport-Security "max-age=31536000; includeSubDomains"

        ProxyPreserveHost On
        RequestHeader set X-Forwarded-Proto "https"
        ProxyTimeout 600

        ProxyPass        / http://127.0.0.1:8080/ flushpackets=on
        ProxyPassReverse / http://127.0.0.1:8080/
    </VirtualHost>
    ```

    Reload Apache:

    ```bash
    sudo a2enmod proxy proxy_http headers ssl
    sudo a2ensite resoflow-ssl.conf
    sudo apache2ctl configtest && sudo systemctl reload apache2
    ```

### 4. Verify public HTTPS deployment

```bash
# 1. Health check over HTTPS
curl -fsS https://resoflow.yourlab.edu/api/health
# Expected: {"status":"ok"}

# 2. Confirm security headers, CSP, and HSTS are present
curl -sI https://resoflow.yourlab.edu/ | grep -iE "strict-transport-security|content-security-policy|x-frame-options|x-content-type-options"

# 3. Confirm internal port 8080 is NOT reachable from outside
# (Run from an external machine — should time out or be refused)
curl --max-time 3 http://resoflow.yourlab.edu:8080/api/health
```

---

## What this does not cover

A resoFlow server still has known weaknesses: the worker holds the Podman socket, users have no resource limits, and there is no second factor. [Known security risks](security-risks.md) lists all of them with what to do about each. Read it before inviting users.

---

## Production hardening checklist

Before inviting users onto a shared or public resoFlow web server:

- [ ] **`RESOFLOW_PATH_SCOPING_MODE=multi_user`** is set in `~/.config/resoflow/resoflow.env`, and a user without grants sees no files.
- [ ] **`RESOFLOW_ENABLE_API_DOCS=false`** is set so `/api/docs`, `/api/redoc`, and `/openapi.json` are disabled on public deployments.
- [ ] **`REDIS_PASSWORD`** is set in `~/.config/resoflow/resoflow.env` (`chmod 600`) and referenced in `REDIS_URL`.
- [ ] **HTTPS / TLS** is enforced at the outer reverse proxy with HTTP → HTTPS redirect and HSTS.
- [ ] **Dedicated non-root service account** owns the Podman services, with POSIX ACLs limited strictly to authorized resoFlow directories and `loginctl enable-linger` enabled.
- [ ] **`SECRET_KEY`** is a stable random secret in `~/.config/resoflow/resoflow.env` (`chmod 600`).
- [ ] **`RESOFLOW_TRUSTED_HOSTS`** lists only your public domain(s) plus `localhost,127.0.0.1`.
- [ ] **Registration policy** is set (`RESOFLOW_ALLOW_REGISTRATION=false` for invite-only servers, or `true` with admin approval required).
- [ ] **Auth rate limiting** is active (`RESOFLOW_AUTH_RATE_LIMIT_PER_MIN=30`, plus proxy-level rate limits for public deployments).
- [ ] **`RESOFLOW_LAUNCHER`** is unset or `podman`. The `local` launcher runs fits inside the worker, with no sandbox between users' jobs and the service account.
- [ ] **Audit log** shows sign-ins with real client addresses, not the server's own. If they are all the same, the HTTPS proxy is not sending `X-Forwarded-For`.
- [ ] **Backups** go to another machine or disk (`RESOFLOW_BACKUP_DIR`), include project files, and a restore has been tried (`~/.local/share/resoflow/scripts/backup.sh` and backup timer active; see [Backup, restore and uninstall](backup-and-restore.md)).
- [ ] **[Known security risks](security-risks.md)** have been read and accepted by whoever is responsible for the server.
- [ ] **Per-user grants** are provisioned and verified (see [Multi-user setup and management](multi-user-setup.md)).
