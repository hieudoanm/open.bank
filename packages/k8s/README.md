# k8s/

Kubernetes manifests for the Open Bank cluster topology — Kustomize base plus
staging/production overlays. The normative rules these manifests implement live
in
[`docs/08-tech-stack/infrastructure/kubernetes.md`](../docs/08-tech-stack/infrastructure/kubernetes.md).

## Layout

```text
k8s/
├── base/                  # environment-agnostic manifests
│   ├── namespace.yaml     # openbank namespace, restricted PodSecurity
│   ├── platform-config.yaml  # shared ConfigMap + secret contract docs
│   ├── *-service.yaml     # Deployment + Service per microservice
│   ├── *-consumer.yaml    # Kafka consumer workloads (same images, /consumer entrypoint)
│   ├── frontend.yaml      # web frontend
│   ├── migrations.yaml    # per-service Cassandra migration Jobs
│   ├── autoscaling.yaml   # HPAs + gateway PDB
│   ├── ingress.yaml       # external entry: /api → gateway, / → frontend
│   └── networkpolicy.yaml # default-deny + explicit east-west/egress allows
└── overlays/
    ├── staging/           # single replicas, no HPA, staging hostname
    └── production/        # SHA-pinned images, production hostname
```

## Usage

```bash
kubectl kustomize packages/k8s/overlays/staging      # render only
kubectl apply -k packages/k8s/overlays/staging       # apply staging
kubectl apply -k packages/k8s/overlays/production    # apply production
```

## Rules

- The repo is the source of truth: no `kubectl edit` in production, no `latest`
  tags — images are pinned to commit SHAs by the deploy pipeline.
- Secrets (`jwt_private_key`, `jwt_public_key`) are synced from the cloud secret
  manager into the `openbank-secrets` Secret; they are never committed.
- Migration Jobs run before the owning service's new revision takes traffic;
  they are idempotent and additive.
- Cassandra and Kafka are managed services outside the cluster namespace;
  workloads are stateless.
- Consumer replicas never exceed the partition count of their topic.
