<p align="center">
  <img src="docs/assets/banner.svg" alt="TripSphere — full-stack travel booking on Azure and Kubernetes" width="100%">
</p>

<div align="center">

[![CI/CD](https://github.com/Ayush2112004/TripSphere/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Ayush2112004/TripSphere/actions/workflows/ci.yml)
[![Terraform](https://img.shields.io/badge/Infrastructure-Terraform-844FBA?logo=terraform&logoColor=white)](terraform/)
[![Kubernetes](https://img.shields.io/badge/Orchestration-K3s-326CE5?logo=kubernetes&logoColor=white)](kubernetes/helm/tripsphere/)
[![Helm](https://img.shields.io/badge/Delivery-Helm-0F1689?logo=helm&logoColor=white)](kubernetes/helm/tripsphere/)
[![Azure](https://img.shields.io/badge/Cloud-Microsoft_Azure-0078D4)](terraform/)
[![Prometheus](https://img.shields.io/badge/Monitoring-Prometheus-E6522C?logo=prometheus&logoColor=white)](#observability)

**[Live application](https://tripsphere.malaysiawest.cloudapp.azure.com) · [API health](https://tripsphere.malaysiawest.cloudapp.azure.com/api/health) · [GitHub Actions](https://github.com/Ayush2112004/TripSphere/actions) · [Operations guide](docs/operations.md)**

An end-to-end DevOps portfolio project by [Ayush Rathi](https://github.com/Ayush2112004).

</div>

---

## Overview

TripSphere is a full-stack travel booking platform for discovering flights, hotels and holiday packages, managing trips, and completing checkout with sandbox payments. Its DevOps implementation takes the application from source code to an HTTPS-enabled deployment on Azure, with infrastructure as code, container packaging, automated delivery, Kubernetes orchestration, monitoring and database recovery practice.

The system runs on **a single Azure VM with K3s**, chosen to fit the scope and budget of a hands-on cloud engineering project. It demonstrates production-oriented practices without claiming enterprise high availability or a production SLA.

| Cloud & runtime | Application delivery | Operations |
| :--- | :--- | :--- |
| Azure VM, VNet, NSG and static public IP | Protected pull-request workflow, GHCR images, Helm upgrades | CPU-based HPA, probes and rollback |
| Terraform with remote Azure Blob state | React/Nginx and Express non-root containers | Prometheus, Grafana and email alerts |
| Ansible host configuration | Traefik ingress and Let's Encrypt TLS | MongoDB Atlas backup and isolated restore |

## Architecture

![TripSphere production architecture: Azure VM, single-node K3s, Traefik, frontend and backend services, HPA and external Atlas database](docs/assets/architecture.svg)

The application uses three logical tiers: presentation, API and database. The first two run as independently managed Kubernetes workloads, and persistence lives in MongoDB Atlas outside the cluster.

- Browser traffic reaches the Azure public DNS endpoint and Traefik. HTTP redirects to HTTPS.
- Traefik terminates TLS and routes to the frontend ClusterIP Service, port **80**, which targets Nginx on **8080**.
- Nginx serves the built React application and proxies `/api/` to the backend Service using Kubernetes DNS (`backend:5000`).
- Express handles API requests and connects to the dedicated `tripsphere_prod` database in Atlas. No MongoDB data volume is required inside K3s.
- ConfigMap values provide non-sensitive settings. An existing Kubernetes Secret injects database credentials, JWT signing material and payment configuration.

### Technology stack

| Layer | Tools |
| :--- | :--- |
| Application | React 18, Vite, Tailwind CSS, Node.js 22, Express, Mongoose, MongoDB Atlas, Stripe test mode |
| Containerization | Docker, multi-stage frontend build, unprivileged Nginx, GHCR |
| Infrastructure | Microsoft Azure, Terraform / AzureRM, Azure Blob remote state, Ansible |
| Orchestration | K3s, containerd, Kubernetes Deployments, Services, HPA, Helm |
| Networking & TLS | Azure VNet / NSG, DNS label, Traefik, cert-manager, Let's Encrypt |
| Automation | GitHub Actions, GitHub Container Registry, SSH deployment, Helm release history |
| Observability | Prometheus, Grafana, Node Exporter, kube-state-metrics, kubelet/cAdvisor, Alertmanager |
| Recovery | Helm rollback, MongoDB Database Tools, compressed backup, checksum, isolated restore |

## Infrastructure as code

![Terraform and Ansible infrastructure architecture](docs/assets/infrastructure.svg)

The Azure environment is defined in [Terraform](terraform/) with an AzureRM provider, tagged resources and an Azure Blob state backend authenticated using Microsoft Entra ID. The VM uses SSH keys rather than password authentication, and Terraform's `prevent_destroy` lifecycle rule protects it from accidental deletion through Terraform.

| Resource | Configuration |
| :--- | :--- |
| Region / VM zone | Malaysia West / zone 2 |
| VM | `Standard_B2as_v2` — 2 vCPU, 8 GiB RAM |
| OS / disk | Ubuntu 24.04 LTS / 30 GB Standard SSD |
| Network | VNet, subnet, network interface, NSG, static Standard public IPv4 |
| Public access | HTTP 80, HTTPS 443, SSH 22 (source configurable) |
| State | Azure Blob backend with Entra ID authentication |
| Configuration management | Ansible common, Docker and legacy Nginx roles |

The [Ansible playbook](ansible/site.yml) defaults to K3s mode through its inventory. The common role installs host prerequisites. The Docker and host Nginx roles run only in Compose mode, avoiding the historical port conflict with Traefik. K3s, cert-manager and observability setup were separate operational steps, not fully automated by that playbook.

## CI/CD

![GitHub Actions pipeline: validation, commit SHA image publishing, SSH/Helm deployment, rollout and health check](docs/assets/pipeline.svg)

Pull requests run the frontend build, backend lint/tests/health check, Helm validation, Terraform validation and Ansible validation. The app pipeline then builds and publishes both images after pushes to `main`. When the deployment variable is enabled, a reusable CD workflow connects to Azure over SSH, checks out the exact commit and upgrades the existing Helm release.

| Pipeline stage | Implementation |
| :--- | :--- |
| Frontend CI | `npm ci` + Vite production build |
| Backend CI | ESLint, Node test runner, MongoDB 7 service and HTTP health smoke test |
| Manifest validation | `helm lint` and `helm template` using production values |
| Container publish | GHCR images tagged with `github.sha` and `latest` |
| Deploy | `helm upgrade --install`, SHA overrides for both images, `--wait`, `--rollback-on-failure`, five-minute timeout |
| Verify | Pod status plus HTTPS `/api/health` check with retries |
| Manual recovery | Workflow dispatch taking a Helm revision |

The Terraform workflow separately validates infrastructure and supports a manually triggered plan on `main` with Azure OIDC. The Ansible workflow checks YAML, syntax and lint. Neither workflow automatically provisions the entire environment.

**Evidence:** [Successful application CI/CD run — 29 Dec 2026](https://github.com/Ayush2112004/TripSphere/actions/runs/52587700752). Frontend, backend, Helm validation, image publication and deployment all completed successfully.

| Workflow | Source |
| :--- | :--- |
| Application CI | [ci.yml](.github/workflows/ci.yml) |
| Reusable CD | [cd.yml](.github/workflows/cd.yml) |
| Manual rollback | [rollback.yml](.github/workflows/rollback.yml) |
| Terraform | [terraform.yml](.github/workflows/terraform.yml) |
| Ansible | [ansible.yml](.github/workflows/ansible.yml) |

## Kubernetes and workload reliability

The Helm release `tripsphere` manages the application in the `tripsphere` namespace, with different values files for local and production environments.

| Workload | Replicas | Service → container | CPU request / limit | Memory request / limit |
| :--- | :---: | :---: | :---: | :---: |
| Frontend | 2 | 80 → 8080 | 50m / 200m | 64Mi / 128Mi |
| Backend | 2–4 (HPA) | 5000 → 5000 | 100m / 400m | 256Mi / 512Mi |

| Control | Purpose |
| :--- | :--- |
| Backend readiness `/api/health` | Reports 503 when the MongoDB connection is not ready; removes the Pod from Service endpoints |
| Backend liveness `/api/live` | Checks that the HTTP process responds independently of database readiness |
| Frontend probes `/` | Check the Nginx HTTP response |
| HPA / metrics-server | Scales backend replicas from 2 to 4 at a 70% target of requested CPU |
| RollingUpdate | Replaces Pods progressively, retaining old healthy Pods while new ones become ready |
| Helm rollback | Recovers the previous successful release if the Helm upgrade fails |

![Scaling up and down and isolated database restore](docs/assets/resilience.svg)

The HPA was exercised with generated load from BusyBox: the backend grew to four replicas and returned to two after load removal and the scale-down stabilization period. Pod deletion demonstrated self-healing. An invalid image tag triggered a failed upgrade and a successful Helm rollback.

> A second replica on the same node improves tolerance of individual Pod failures, not VM or zone failure. See [engineering decisions](docs/engineering-decisions.md) for the trade-offs.

## HTTPS and security

![Certificate issuance and HTTPS request flow](docs/assets/tls.svg)

cert-manager uses ACME HTTP-01 with staging and production ClusterIssuers. The production Certificate writes the signed certificate and private key into `tripsphere-prod-tls`; Traefik consumes that Secret for TLS termination. A separate HTTP ingress applies the HTTPS redirect middleware. The certificate was Ready and HTTPS verified; its automated renewal is configured but has not yet been observed through a full renewal cycle.

Container and Pod hardening includes:

- Non-root backend (UID/GID **1000**) and unprivileged Nginx frontend (UID/GID **101**).
- `allowPrivilegeEscalation: false`, `capabilities.drop: [ALL]` and `seccompProfile: RuntimeDefault`.
- Disabled automatic ServiceAccount token mounting for the application Pods.
- Internal ClusterIP services and externally managed secrets; the database account has database-scoped access.
- GitHub workflow credentials supplied as Secrets, with OIDC for the Terraform plan workflow.

The system is hardened for a portfolio baseline, not represented as fully security-audited. See [security notes and limitations](docs/engineering-decisions.md#security-boundaries).

## Observability

![Monitoring pipeline: host and Kubernetes metrics, Prometheus, Grafana, Alertmanager and email](docs/assets/monitoring.svg)

Prometheus, Grafana, Node Exporter and Alertmanager run on the Azure VM as host services. kube-state-metrics runs in Kubernetes; the kubelet's cAdvisor endpoint exposes container resource metrics. Prometheus scrapes the sources, Grafana queries Prometheus, and Alertmanager routes firing alerts to an email receiver. The host Prometheus build uses static targets; its kubelet scrape uses TLS verification and scoped RBAC credentials.

| Signal | Source | What it reveals |
| :--- | :--- | :--- |
| VM CPU, memory and disk | Node Exporter | Host capacity and saturation |
| Container CPU / memory | cAdvisor | Workload resource consumption |
| Desired / available replicas | kube-state-metrics | Deployment health and Pod state |
| Scrape availability | Prometheus `up` | Whether a configured metrics endpoint is reachable |
| Alerts | Prometheus rules → Alertmanager | Actionable operational notifications |

The configured alert rules cover scrape target downtime, high backend memory and unavailable backend replicas. A synthetic test alert moved from pending to firing, reached Alertmanager, and an email notification was received. The temporary test rule was removed afterward.

See [operations and monitoring](docs/operations.md#monitoring) for access, queries and checks.

## Database separation and recovery

MongoDB Atlas provides persistence separately from the workload lifecycle. A dedicated `tripsphere_prod` database and a database-scoped application user isolate TripSphere from unrelated project data.

A manual backup drill used `mongodump` from a MongoDB tools container, stored the compressed archive with restricted permissions, checked gzip integrity and generated a SHA-256 checksum. An isolated MongoDB restore then verified collection counts without modifying the live database.

The seed script requires explicit passwords, the expected database name and empty application collections. It no longer clears existing collections or logs initial passwords. **Do not run the current seeder against an existing database.**

Backup and restore were tested manually. Automated schedules, off-VM retention, point-in-time recovery and full-service disaster recovery remain future work.

## Verification snapshot

The following is the recorded deployment verification on **29 Dec 2026**, not an automatically updating status page.

| Check | Observed result |
| :--- | :--- |
| GitHub Actions | [All five application/deployment jobs passed](https://github.com/Ayush2112004/TripSphere/actions/runs/52587700752) |
| Kubernetes Pods | 2 backend + 2 frontend, all Ready / Running, zero restarts at the recorded check |
| Helm | Revision 11 deployed |
| HPA | 2 replicas at 1% CPU; previous load test scaled 2 → 4 → 2 |
| TLS | Production and staging Certificates Ready |
| HTTPS API | HTTP success, database connected |
| Monitoring | Prometheus, Grafana and Alertmanager active; test email received |
| Recovery | Failed-image rollback and isolated MongoDB restore demonstrated |
| Non-root workload execution | Backend UID 1000, frontend UID 101 verified in running Pods |

Deployment and workflow checks are point-in-time observations. The [live health endpoint](https://tripsphere.malaysiawest.cloudapp.azure.com/api/health) can be checked separately when the VM is running.

## Repository guide

```text
TripSphere/
├── .github/workflows/          # CI, CD, rollback, Terraform and Ansible checks
├── client/                     # React/Vite application, Nginx config, Dockerfile
├── server/                     # Express API, tests, database models, Dockerfile
├── terraform/                  # Azure network, VM, remote state configuration
├── ansible/                    # Inventory, playbook and configuration roles
├── kubernetes/
│   ├── helm/tripsphere/        # Preferred application deployment: Helm chart
│   ├── infra/cert-manager/     # Staging and production certificate resources
│   └── *.yml                   # Earlier standalone manifests for learning
├── docker-compose.yaml         # Legacy single-host Compose configuration
└── docs/                       # Architecture assets and operations documentation
```

| Document | Contents |
| :--- | :--- |
| [Operations guide](docs/operations.md) | Local setup, Helm prerequisites, verification, troubleshooting and recovery |
| [Engineering decisions](docs/engineering-decisions.md) | Design trade-offs, security boundaries, and future improvements |

## Run locally

Prerequisites: Node.js 22, npm, and a reachable development MongoDB instance. Use an isolated development database, never the live URI.

```bash
git clone https://github.com/Ayush2112004/TripSphere.git
cd TripSphere
cp server/.env.example server/.env
```

Edit `server/.env` with a development URI, a strong random development JWT secret and the required settings. Keep `.env` files outside version control. See [environment variables](docs/operations.md#local-development).

```bash
# Terminal 1 — API
cd server
npm ci
npm run dev

# Terminal 2 — frontend (from the repo root)
cd client
npm ci
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). The Vite development proxy forwards API calls to port 5000. The current seed script is guarded for an empty production-named database, so it is not a generic local data initializer.

For Kubernetes deployment use the [Helm chart](kubernetes/helm/tripsphere/) with appropriate images and environment values. The standalone manifests and Compose file are retained as earlier learning/legacy configurations; consult the operations guide before using them with the current images.

## What this project demonstrates

- Building and delivering an application from Git commit to a running, HTTPS-enabled Kubernetes service.
- Designing Azure infrastructure as code and separating application releases from infrastructure planning.
- Diagnosing DNS, certificate, image pull, database, memory and metrics issues using practical verification commands.
- Understanding the difference between process health, traffic readiness, replica state and resource metrics.
- Recovering from failed releases and validating database backups without overwriting live data.

<div align="center">

**Project by [Ayush Rathi](https://github.com/Ayush2112004)**

DevOps · Cloud Infrastructure · Kubernetes · CI/CD · Observability

</div>
