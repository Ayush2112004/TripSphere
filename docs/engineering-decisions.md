# Engineering decisions and trade-offs

[Back to README](../README.md) · [Operations guide](operations.md)

## Design decisions

| Decision | Reason | Trade-off |
| --- | --- | --- |
| Azure VM + K3s instead of AKS | Learn cluster operations on a small cloud budget | Single node is a control-plane and workload failure domain |
| External MongoDB Atlas | Keep data independent of ephemeral application Pods | External connectivity and scoped credentials are critical dependencies |
| ClusterIP backend + frontend Nginx proxy | Stable service discovery and same-origin API routing | Nginx and ingress are additional routing components to troubleshoot |
| Helm instead of standalone YAML for releases | Environment values, templates and release history | Chart values and image versions must remain compatible |
| GitHub Actions push-based CD | Straightforward delivery via SSH from CI to VM | Requires protected credentials and VM SSH reachability; this is not GitOps |
| Commit SHA image tags | Associate both deployed containers with one reviewed source version | Tags are a convention; immutable registry enforcement or digest pinning is stronger |
| Readiness and liveness separated | Stop routing requests when DB is unready without treating a dependency outage as a dead process | Needs meaningful endpoint behavior and tuned probe timings |
| CPU-based HPA | Demonstrate resource-driven autoscaling | CPU is only one demand signal, and the single VM limits capacity |
| Host monitoring services + in-cluster metric sources | Reuse the existing VM monitoring setup while observing Kubernetes | Static target drift, token renewal and host failure can interrupt visibility |
| Manual backup and isolated restore | Demonstrate recovery without changing live data | No scheduled offsite retention or measured recovery objectives |

## Reliability evidence

The project included intentionally failing an image pull during a release. The previous healthy replicas remained available while the new Pod failed readiness; Helm recovered the last successful revision. This verifies the configured recovery path for that failure, not all possible incidents. A rolling update during port migration also produced a transient 502 before a retry succeeded, so zero downtime is not claimed.

A competing legacy host Nginx process previously occupied port 80. Disabling the host service allowed Traefik to own the ingress ports. The Ansible deployment mode now prevents the old Nginx role from being applied in K3s mode.

An initial MongoDB URI without an explicit database name resolved to an unrelated default database. The deployment was corrected to a dedicated TripSphere database and user. The current seed guard prevents accidental insertion into an unexpected or non-empty application database.

## Security boundaries

- Application Pods run with non-root users, dropped capabilities, default seccomp and no automatic ServiceAccount token mount. These are container hardening controls, not a complete container sandbox or formal audit.
- Kubernetes Secrets keep confidential settings separate from chart values. Base64 encoding is not encryption. Secret-at-rest encryption, a full RBAC audit and external secret management were not independently verified.
- HTTPS is terminated at Traefik; the frontend and backend communicate over internal HTTP. NetworkPolicy enforcement and internal mTLS are not documented as implemented.
- SSH source access is configurable in Terraform. Review actual NSG source ranges and limit administrative access where practical. GitHub-hosted runner reachability must be considered before changing SSH rules.
- Rotate any historical credentials or keys that may have been exposed and review repository history. Removing a file from current tracking does not revoke the credential.
- The application payment flow is for sandbox/demo use, not a claim of PCI compliance or a real travel transaction service.

## Next improvements

The current milestone is a deployed, observable single-node application with tested workload recovery. The following are proposed improvements, not completed features.

| Area | Improvement |
| --- | --- |
| Availability | Multi-node cluster or AKS, availability zones, scheduling spread and capacity planning |
| Security | Narrow administrative ingress, private access, secret manager, credential rotation, network policies, image scanning and supply-chain controls |
| Delivery | Digest pinning, separate staging environment, automated rollback for external smoke-test failures, chart version strategy |
| Provisioning | Automate K3s, cert-manager, Helm prerequisites and monitoring configuration in version-controlled roles; verify clean rebuild and idempotency |
| Observability | Version-control sanitized dashboards/rules, reliable service discovery, external uptime probes, application metrics and centralized logs |
| Recovery | Scheduled encrypted offsite backups, retention policy, consistent snapshots, measured RPO/RTO and full-service restore drill |
| Maintenance | Align legacy Compose port/healthcheck and standalone manifests with current hardened images, or explicitly archive the legacy deployment path |

## Evidence and sources

Repository inspection used the current main-branch implementation from commit [332177f](https://github.com/Ayush2112004/TripSphere/commit/332177fb5593c1d408660fe06b3f2056ee908997). The [29 Dec 2026 CI/CD run](https://github.com/Ayush2112004/TripSphere/actions/runs/52587700752) confirms all five application pipeline jobs succeeded. Deployment snapshots, alert tests, load tests and recovery results reflect the recorded operator checks; the live VM was not independently audited while preparing this documentation.
