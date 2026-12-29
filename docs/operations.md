# TripSphere operations guide

This guide describes the repository's current Helm-based application deployment and the environment that was validated on 29 Dec 2026. Host setup, secrets and live monitoring configuration require separate operator access; the repo is not a one-command recreation of the entire Azure environment.

[Back to README](../README.md) · [Engineering decisions](engineering-decisions.md)

## Local development

Use Node.js 22 and a dedicated development database. From the repo root:

```bash
cp server/.env.example server/.env
```

Populate the file privately. The following are example values, not production credentials.

| Key | Example / purpose |
| --- | --- |
| `PORT` | `5000` |
| `NODE_ENV` | `development` |
| `CLIENT_URL` | `http://localhost:5173` |
| `MONGO_URI` | `mongodb://127.0.0.1:27017/tripsphere_dev` |
| `JWT_SECRET` | Generate a strong random secret |
| `STRIPE_SECRET_KEY` | Own Stripe test-mode key, if testing payments |

Install and run the backend and client separately with `npm ci` and `npm run dev`. Vite proxies `/api` to the local backend. The backend health check requires a reachable MongoDB instance. To verify source locally:

```bash
npm --prefix server ci
npm --prefix server run lint
npm --prefix server test
npm --prefix client ci
npm --prefix client run build
curl -fsS http://localhost:5000/api/health
```

Run the final curl only after starting the backend. Tests should use isolated data and test environment values. The current [seed script](../server/scripts/seed.js) intentionally rejects any database except `tripsphere_prod`, requires both seed passwords and checks for existing records. Do not point local development at the real production database or bypass these safeguards.

## Azure and Helm prerequisites

The Terraform and Ansible files are independently maintained. Use `terraform fmt -check -recursive`, `terraform init -backend=false`, and `terraform validate` to check source without connecting to remote state. Real infrastructure planning requires configured Azure credentials, provider variables and access to the existing state backend. Review the plan before any apply. The Azure Blob state backend must already exist or be bootstrapped separately. Do not commit state files, plans containing sensitive values, SSH private keys or secret-bearing variable files.

On the VM, K3s must already be installed and healthy. Helm, Traefik, metrics-server and cert-manager must be available. Provision the namespace and the `tripsphere-secrets` Secret using a secure method. Required app Secret keys include `MONGO_URI`, `JWT_SECRET` and `STRIPE_SECRET_KEY`. Keep `PORT`, `CLIENT_URL` and `NODE_ENV` in the chart ConfigMap. Do not print decoded Secret data.

Apply the staged/prod Certificate and ClusterIssuer manifests only after validating the DNS name, ACME contact and network access; certificate issuance and installation are independent of the application release. For a different installation, update all domain settings together.

Validate the Helm chart from the repo root:

```bash
helm lint kubernetes/helm/tripsphere -f kubernetes/helm/tripsphere/values-prod.yml
helm template tripsphere kubernetes/helm/tripsphere \
  --namespace tripsphere \
  -f kubernetes/helm/tripsphere/values-prod.yml
```

For local Kubernetes use compatible locally built or registry images that match the current non-root container ports. Default chart and production-values image tags are historical; explicitly override both tags for a coordinated release. The old standalone manifests and Compose file are not the production source of truth. At the time of repository inspection the tracked Compose file still targeted frontend port 80, whereas current frontend images listen on 8080. Review that mapping and healthcheck before running Compose with current images.

## Release verification

The normal release entrypoint is GitHub Actions. It pushes images tagged with the commit SHA, then the CD workflow checks out that SHA on the VM and passes it to Helm. A successful workflow requires both the Helm operation and the public health check to pass.

VM inspection commands (no mutations):

```bash
sudo kubectl get nodes
sudo kubectl get deploy,pods,svc,hpa,ingress -n tripsphere
sudo kubectl get certificate -n tripsphere
sudo helm status tripsphere -n tripsphere --kubeconfig /etc/rancher/k3s/k3s.yaml
sudo helm history tripsphere -n tripsphere --kubeconfig /etc/rancher/k3s/k3s.yaml
curl -fsS https://tripsphere.malaysiawest.cloudapp.azure.com/api/health
```

Example health response shape:

```json
{
  "status": "OK",
  "service": "TripSphere REST API",
  "database": "connected"
}
```

The real response also includes a timestamp. Verify the image identity and runtime user without exposing environment values:

```bash
sudo kubectl get deploy -n tripsphere -o custom-columns='NAME:.metadata.name,IMAGE:.spec.template.spec.containers[0].image'
sudo kubectl exec -n tripsphere deployment/backend -- id
sudo kubectl exec -n tripsphere deployment/frontend -- id
```

## Troubleshooting

| Symptom | Inspect | Likely boundary |
| --- | --- | --- |
| ImagePullBackOff / ErrImagePull | `kubectl describe pod` and image tag | Registry, tag, network or credentials |
| Running but not Ready | Pod events/logs; readiness endpoint | HTTP listen port, DB connection or configuration |
| HTTP 502 / 503 | Ingress, Services, EndpointSlices, logs | Traefik → Nginx → API; readiness |
| HTTPS error | Certificate, ClusterIssuer and challenges | DNS, HTTP-01 reachability, TLS Secret |
| HPA unknown | `kubectl top pods`, HPA events, metrics-server | Metrics API or resource requests |
| Grafana no data | Prometheus targets and query result | Scrape, auth, label or query issue |

```bash
sudo kubectl describe pod -n tripsphere <pod-name>
sudo kubectl logs -n tripsphere deployment/backend --tail=100
sudo kubectl get endpointslices -n tripsphere
sudo kubectl describe hpa backend-hpa -n tripsphere
sudo kubectl top pods -n tripsphere
sudo kubectl describe certificate tripsphere-prod -n tripsphere
```

Replace placeholders first. Do not share logs containing sensitive values. A successful scrape does not establish application health, and a failing scrape does not prove the application is down.

## Rollback

An invalid image was used in an intentional earlier release test. Helm's failure recovery restored the previous successful configuration. For manual recovery, inspect Helm history and choose a verified healthy release revision. The [rollback workflow](../.github/workflows/rollback.yml) takes a revision and uses the same production concurrency group as CD.

The workflow is configured but a workflow-dispatched rollback was not separately observed during the documented tests. The direct Helm rollback / failed-upgrade recovery was tested.

Authorized manual rollback example (changes the live application; do not run as a routine check):

```bash
sudo helm rollback tripsphere <known-good-revision> \
  --namespace tripsphere \
  --kubeconfig /etc/rancher/k3s/k3s.yaml \
  --wait --timeout 5m
curl -fsS https://tripsphere.malaysiawest.cloudapp.azure.com/api/health
```

A rollback restores the Helm release, not the database. External Secrets and data changes require separate recovery. If the public health curl fails after a successful Helm upgrade, the workflow fails but Helm's automatic rollback does not cover that later shell command.

## Monitoring

![Observability architecture](assets/monitoring.svg)

Prometheus, Grafana and Alertmanager are host systemd services. The application K3s metrics endpoint and kube-state-metrics service are scrape sources. The Ubuntu-packaged Prometheus uses static target configuration because Kubernetes service discovery was unsupported by the installed build. A kubelet scrape uses HTTPS, a CA file and scoped RBAC token; token renewal is handled on the host and should be periodically verified.

From the **local** workstation (not inside the VM), use an authorized SSH key and tunnel:

```bash
ssh -N -i ~/.ssh/<your-azure-key> \
  -L 3000:127.0.0.1:3000 \
  -L 9090:127.0.0.1:9090 \
  -L 19093:127.0.0.1:9093 \
  azureuser@tripsphere.malaysiawest.cloudapp.azure.com
```

Keep the tunnel terminal open. Access Grafana at `http://localhost:3000`, Prometheus classic UI at `http://localhost:9090/classic/graph`, rules at `/classic/rules`, and alerts at `/classic/alerts`. Alertmanager's HTTP API is available at `http://localhost:19093/api/v2/alerts` even if a packaged UI route is missing. Monitoring is not routed via public application ingress. Check NSG and host bindings before assuming the monitoring ports are unreachable from the internet.

On the VM:

```bash
sudo systemctl is-active prometheus grafana-server prometheus-alertmanager
sudo promtool check config /etc/prometheus/prometheus.yml
sudo promtool check rules /etc/prometheus/rules/tripsphere-alerts.yml
sudo amtool check-config /etc/prometheus/alertmanager.yml
curl -fsS http://localhost:9090/api/v1/targets
curl -fsS http://localhost:9090/api/v1/rules
curl -fsS http://localhost:9093/api/v2/alerts
```

Example PromQL queries:

```promql
up
kube_deployment_status_replicas_available{namespace="tripsphere"}
kube_pod_container_status_restarts_total{namespace="tripsphere"}
sum by (pod) (rate(container_cpu_usage_seconds_total{namespace="tripsphere",container!=""}[5m]))
max by (pod) (container_memory_working_set_bytes{namespace="tripsphere",pod!=""}) / 1024 / 1024
```

cAdvisor labels vary by runtime and scrape configuration; inspect the active series before using per-container aggregations. Avoid double-counting pod-level and container-level series.

| Alert | Rule intent |
| --- | --- |
| PrometheusTargetDown | Scrape target down for 2 minutes |
| TripSphereBackendHighMemory | Maximum recorded backend Pod memory above 500 MiB for 5 minutes |
| TripSphereBackendReplicasUnavailable | Desired backend replicas exceed available replicas for 2 minutes |

SMTP credentials and scrape token material remain in restricted host files, not this repository. Validate notification delivery using an approved synthetic test and remove test rules afterward.

## Database backup and recovery

The manual recovery exercise used a MongoDB 7 tools container to dump only the dedicated database. A compressed archive was saved in a restricted directory on the VM, checked with `gzip -t` and hashed using `sha256sum`. The backup was then restored to an isolated MongoDB container without exposing a port or writing to live Atlas.

Recorded restore counts from the drill:

| Collection | Documents |
| --- | ---: |
| users | 2 |
| flights | 6 |
| hotels | 4 |
| rooms | 6 |
| holidaypackages | 2 |
| bookings | 2 |
| payments | 2 |
| newslettersubscribers | 1 |
| reviews | 0 |
| user (empty) | 0 |

Total: 25 documents across these inspected collections. This is a point-in-time test inventory; it does not imply that current production data is identical.

For future recovery: restrict access to the archive, verify the checksum using an independently retained digest, restore to a non-production target, compare collection/document counts and test application functionality before considering a production cutover. Coordinate a consistent backup window for active writes. The current local-only manual dump is not a complete disaster recovery strategy.

## Portfolio screenshot checklist

The diagrams in the README are architectural illustrations, not screenshots. Capture real, sanitized screenshots if you want to extend the portfolio evidence:

- TripSphere homepage with the HTTPS URL visible.
- Successful GitHub Actions job graph and Helm release history.
- HPA before/during/after load and Pods recovering from deletion.
- Grafana panels for backend CPU, memory and replica availability.
- Alertmanager firing alert and redacted email notification.
- Certificate Ready output and isolated restore counts.

Avoid screenshots of Secret output, SSH private keys, cloud subscription IDs, connection strings, passwords, access tokens or private user records.
