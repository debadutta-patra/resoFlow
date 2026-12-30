# Licences and sources of the offline bundle

resoFlow itself is under the GNU General Public License, version 3 or later (`LICENSE` in the bundle). Its source code is at https://github.com/debadutta-patra/resoFlow; the version of a bundle is in the name of its archive.

The bundle also contains these programs. It is meant for the machines of whoever made it, not for passing on; keep this folder with every copy.

| Part | Licence | Texts | Source |
|---|---|---|---|
| Podman and its helpers (`podman/`) | Apache-2.0 and GPL-2.0, see the list | `podman/` | `podman/README.md` |
| PostgreSQL | PostgreSQL License | `postgresql/` | https://www.postgresql.org/ftp/source/ |
| Redis | RSALv2 or SSPLv1, at your choice; parts BSD-3-Clause | `redis/` | https://github.com/redis/redis |
| Caddy, in the web image | Apache-2.0 | `caddy/` | https://github.com/caddyserver/caddy |
| JavaScript packages, in the web image | MIT, BSD, ISC, Apache-2.0 and others | `third-party-licenses.txt` of the running app | npm, by the name and version there |
| MathJax, in the documentation in the web image | Apache-2.0 | `/docs/javascripts/mathjax-3.2.2/LICENSE.txt` of the running app | https://github.com/mathjax/MathJax |
| spex, in the API image and the web image | MIT or Apache-2.0 | `/usr/local/share/licenses/spex/` in the API image, with its Rust packages in `THIRD-PARTY.txt` | https://github.com/debadutta-patra/spex |
| ChemEx, in the API, worker and ChemEx images | GPL-3.0-or-later | with the package in the image | https://github.com/gbouvignies/ChemEx |
| All other packages in the images | see the lists | `texts/` for Alpine; in the image for Debian and Python | `images/`, one list per image |

`VERSIONS` names the versions that `podman/`, `postgresql/`, `redis/` and `caddy/` were collected for. The lists in `images/` are written when a bundle is made.
