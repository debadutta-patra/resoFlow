# NMRbox deployment and per-user path scoping

**Status:** Implemented on `feat/per-user-path-scoping`, except the NMRbox integration itself (hosting, SSO, group sync), which waits on NMRbox support. The text below is the original design; [the runbook](nmrbox-operator-runbook.md) describes how the result is operated.

## Goal

Design resoFlow to serve concurrent users from one centralized installation under a single install/service account. Users sign in to resoFlow and can browse and use only directories explicitly allowed for their app account. NMRbox support will be consulted about hosting and service deployment after this architecture is defined; those platform details should not determine whether the application has correct multi-user isolation.

## Current application state

- Projects are owned by a `User`; project, spectrum, and analysis routes generally authorize through that ownership relationship. Superusers currently have a project access override.
- The filesystem API has one process-wide root list from `RESOFLOW_CONTAINER_DATA_ROOT`, `PROJECTS_STORAGE_PATH`, and `RESOFLOW_EXTRA_BROWSE_ROOTS`. `/api/fs/browse`, `/read`, `/mkdir`, and `/exists` authenticate a user but do not narrow roots by that user.
- `SpectrumCreate`, `SpectrumUpdate`, and project import accept filesystem paths. Many analysis endpoints and Celery tasks later open those persisted paths. Scoping only the browser would therefore leave direct-API and background-job paths unchecked.
- The API and worker run under the install account, rather than the signed-in user's Unix identity. The app therefore needs its own per-user path grants. Host permissions still matter: the install account must be able to access authorized roots, and its access should be limited to the paths the deployment intends resoFlow to handle.

Relevant code: `backend/app/routers/fs.py`, `backend/app/routers/projects.py`, `backend/app/routers/deps.py`, `backend/app/services/path_utils.py`, `backend/app/models.py`, and `backend/app/celery_app.py`.

## NMRbox deployment facts to account for

NMRbox material describes home and archive directories as private by default, with group sharing available through NMRbox-managed lab groups or shared folders; `/public` is a common shared area. Published NMRbox examples show home paths in more than one layout, so deployment must discover or configure the actual home path instead of constructing it from one hard-coded pattern. Validate the current mount layout, identity integration, and available service permissions with NMRbox before deployment.

- [NMRbox platform paper: account homes and data storage](https://pmc.ncbi.nlm.nih.gov/articles/PMC5406371/)
- [NMRbox platform paper: data privacy and sharing mechanisms](https://pmc.ncbi.nlm.nih.gov/articles/PMC8802229/)
- [NMRbox file locations workshop reference](https://api.nmrhub.org/files/12/50/nmrbox20-maciejewski-nmrbox-intro.pdf#page=21)

## Shared-install service model

The target is a single shared instance running as the install account. Do not impersonate users or rely on the browser UI as the enforcement point. Every API request is authorized against the signed-in resoFlow user; every Celery task resolves the owning user and applies the same policy. Authentication establishes the app principal; it does not automatically grant filesystem access.

- Authenticate users through resoFlow accounts or an approved identity provider. If accounts map to local workstation users, make that mapping administrator-controlled; do not trust a username or path supplied by the browser.
- Configure host filesystem ACLs so the install account has only the read/write access required for resoFlow's configured roots. For users' private data, grant the service account access only where workstation policy allows it. If the install account cannot read a path, the app must report it as unavailable even when a path grant exists.
- Treat app-level grants as the tenant boundary for access through resoFlow. Since all requests execute as the install account, this design does not prevent that OS account or a compromised server process from reading any path the OS permits it to read. Keep service permissions narrow and document this trust boundary for workstation administrators.
- Do not use `sudo`, setuid, or user-controlled worker commands to switch Unix identities. If stronger isolation from the service account itself becomes a requirement, it needs a separate privileged broker or per-user processes and becomes a different deployment model.

NMRbox SSO/OIDC may be used if administrators provide an approved client and claims contract. Otherwise, use resoFlow accounts with administrator-managed identity and path grants. In either case, do not treat an email address or client-supplied username as proof of a Unix account.

## Concurrency requirements

- Build an authorization context from the authenticated app user for each request. Do not put the current user, selected roots, grants, or path scope in process-global mutable state or reuse one user's context for another request.
- Make path authorization helpers stateless: take the user/principal, canonical path, and requested operation as explicit inputs. Resolve roots and grants for that user from persistent state; do not cache them across users. If grant caching is later needed, key it by user and invalidate it on every grant change.
- Keep project paths, uploads, temporary files, run directories, and job identifiers tenant-specific. Concurrent requests and worker tasks must not share mutable working directories or filenames across users.
- Pass the owning user and project identifiers with queued work. A worker must construct a fresh authorization context for each task and re-check access when it starts and before sensitive file operations. One task's user or path scope must never carry over to the next task in a reused worker process.
- Make authorization and grant changes transactionally consistent. A request or task must use the effective grant state for its operation; revocation must prevent later operations and must stop queued tasks from opening the revoked path.
- Preserve the existing deployment's process-wide path behavior only in an explicit single-user mode. Multi-user mode must fail closed if identity or per-user grant context is missing.

## Path authorization model

Introduce a server-side path authorization service with two separate questions: *is this path inside a configured root?* and *does this user have this operation on that root?*

- Resolve each signed-in app user to a stable internal user ID and a set of allowed canonical roots. Map to an NMRbox/workstation principal only through trusted identity claims or administrator-managed configuration. Never accept a root directory from the client as authority.
- Support per-user roots for private home, archive, or scratch only when the administrator explicitly grants them. Treat scratch as temporary and potentially unavailable; do not make it the default durable project location.
- Store explicit path grants scoped to one app user or an approved group, with canonical root and capabilities such as `browse`, `read`, `create`, `write`, and `delete`. Default to no grants beyond the configured private workspace. Source group membership from NMRbox if a supported interface exists; otherwise require an administrator-managed grant. Do not let one app user grant another user access.
- Keep read-only source roots separate from writable resoFlow project roots. Create projects only in a dedicated per-user resoFlow workspace (for example, a subdirectory under that user's home). Browsing `/public` should not imply permission to create or delete files there.
- Canonicalize paths after host/container translation, check containment against canonical roots, and reject symlink escapes. Prefer descriptor-relative operations for writes where feasible to reduce symlink race conditions. Avoid returning other users' root paths or usernames in root listings and errors.
- Define an explicit, logged administrative override. `is_superuser` should not silently turn into unrestricted filesystem access; changing grants or accessing another user's data should be deliberate and auditable.

## Enforcement coverage

Make one authorization helper mandatory at every point where a path is accepted, resolved, opened, written, or deleted.

1. **Filesystem API:** scope default roots and every requested path in `/browse`, `/read`, `/mkdir`, and `/exists`; return only roots the current user can use and make create permissions visible to the UI.
2. **Project and spectrum APIs:** authorize project directory creation and import; validate `file_path`, peak-list paths, ancillary list paths, results paths, and path updates. Imported `project.json` paths must be checked before records are attached or updated.
3. **Analysis and export APIs:** validate persisted spectrum paths before reads, report/plot/export generation, file downloads, restore operations, and cleanup/deletion. Project ownership alone does not authorize an arbitrary path stored on that project.
4. **Celery jobs and ChemEx:** carry the owning user/project identity in task arguments or resolve it from the database, then re-check grants when a task starts and before opening source paths. Do not trust a path merely because it was authorized when queued; grants can be revoked while work waits.
5. **Project and path migration:** preserve existing project ownership. Do not automatically grant every app user access to existing global browse roots. An administrator must assign legacy roots to users/groups and select capabilities before enabling multi-user mode.

## User experience

- The file picker starts in the user's resoFlow workspace and offers only roots granted to that app user.
- Read-only roots can be used to select spectra but do not show create-folder actions. Writable workspace roots allow project creation.
- A denied path gets a neutral “not available to this account” response. Do not disclose whether another user's path exists.
- Existing NMRbox group shares appear only for users with an effective grant. Shared data remains subject to NMRbox's filesystem permissions.

## Implementation phases

### Phase 0 — Set the shared multi-user architecture

Define the concurrent request and worker authorization context, identity model, path-grant model, service-account trust boundary, and explicit single-user compatibility mode. These app architecture decisions should be made without waiting for deployment-specific NMRbox answers.

### Phase 1 — Identity and grants

Add path-grant persistence associated with app users (and optional group grants), a migration, and a controlled admin workflow for managing grants. Implement root resolution, canonicalization, access checks, and audit events as a shared backend service. Keep path policy independent of FastAPI routes so Celery and service code use the same rules.

### Phase 2 — Close path entry points

Apply checks to filesystem endpoints, project create/import, spectrum create/update, stored path reads, exports, and destructive operations. Add checks to worker tasks at execution time. Replace direct path access in route/service code with authorized resolver/open helpers where practical. Preserve local-development behavior through an explicit single-user configuration, not a global multi-user bypass.

### Phase 3 — Frontend and deployment

Update the file picker to consume authorized root metadata and read/write capabilities. Add NMRbox-specific deployment configuration and operator documentation for identity mapping, project workspace location, shared-root grants, service restarts, and account deprovisioning. Keep the existing workstation installer separate unless the same service model applies.

### Phase 4 — Concurrency and security verification

Add a two-user access matrix covering private home, archive, scratch, app workspace, group share, `/public`, ungranted paths, and nonexistent paths. Exercise simultaneous browse/read/write/import requests, overlapping project and worker activity, direct API path injection, symlink escapes, project-linked reads, exports, queued tasks, grant revocation, and admin audit. Verify worker reuse cannot leak one task's identity or scope into another.

### Phase 5 — NMRbox deployment consultation

Once the application architecture and its security behavior are concrete, contact NMRbox support about the preferred centralized hosting route, service lifecycle, network exposure, authentication integration, storage access/ACLs, and support for the required runtime components. Adapt deployment packaging and operations to their guidance without weakening the app's per-user authorization model. Pilot deployment follows their approval and operational requirements.

## Acceptance criteria

- User A cannot list, read, write, import, analyze, export, or delete a path under User B's private roots, including by supplying a path directly to an API or through an existing project record.
- A user can select files in their private roots and in explicitly granted shared roots; write actions work only within their app workspace or roots explicitly granted write access.
- Symlinks and path translation cannot escape the user's effective roots.
- A queued task cannot continue accessing a path after its grant is revoked.
- Simultaneous requests and reused worker processes cannot cross-contaminate user identities, allowed roots, or file operations.
- The service account can access each granted root as required, and has no broader filesystem permissions than the workstation administrator intends resoFlow to use. The residual trust in the install account and server process is documented.
- Project owner checks, user deactivation, and any administrator override remain enforced and auditable.

## Main risk

The app policy protects users from one another through the resoFlow interface and API. Because the service runs as one install account, it cannot provide OS-level isolation between users for paths that account can access. Narrow service-account ACLs, strict path authorization, and auditable grants are required; per-user process isolation would be needed for a stronger boundary.
