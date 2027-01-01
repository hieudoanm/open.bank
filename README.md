# open.bank

[![CI](https://github.com/hieudoanm/open.bank.go/actions/workflows/ci-server.yaml/badge.svg?branch=master)](https://github.com/hieudoanm/open.bank.go/actions/workflows/ci-server.yaml?branch=master)
[![License: GPLv3](https://img.shields.io/badge/license-GPLv3-blue.svg)](LICENSE)

Topics: `banking`, `microservices`, `go`, `event-driven`, `nextjs`

A full-stack banking application demonstrating core financial operations —
account registration, authentication, balance inquiry, and fund transfers —
built as an event-driven microservices system.

![open.bank — a full-stack banking application](assets/branding/png/og.png)

**Live demo:** <https://hieudoanm.github.io/open.bank.go/>

## Screenshots

|                                                                            |                                                                                  |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| ![Landing](packages/landing/screenshots/00-home.png)                       | ![Sign in](packages/apps/cross/tauri/screenshots/00-login.png)                   |
| ![Register](packages/apps/cross/tauri/screenshots/01-register.png)         | ![Dashboard](packages/apps/cross/tauri/screenshots/02-dashboard.png)             |
| ![Transfer](packages/apps/cross/tauri/screenshots/03-transfer.png)         | ![Transfer status](packages/apps/cross/tauri/screenshots/04-transfer-status.png) |
| ![Transactions](packages/apps/cross/tauri/screenshots/05-transactions.png) |                                                                                  |

## Features

- **Account registration & auth** — JWT issuance with refresh tokens via the
  Auth service.
- **Balance inquiry** — Cassandra-backed account balances with LWT/paxos
  updates.
- **Fund transfers** — an event-driven debit/credit saga orchestrated by the
  Transfer service over Kafka (`transfers`, `transfers.dlq` topics).
- **Transaction read model** — Kafka projections power query-side transaction
  history.
- **API gateway** — routing, JWT enforcement, rate limiting and CORS in front of
  all services.
- **Production-shaped infra** — Docker Compose for local dev; cloud deployment
  (Terraform + Kubernetes) is planned — see `docs/11-deployment.md`.

## Get Started

One-command setup — creates `.env` with a generated development RSA key pair and
starts the full stack:

```sh
./scripts/install.sh
```

Or manually:

```sh
cp .env.example .env   # fill in JWT keys (see comments in the file)
docker compose up --build
```

The frontend is served at <http://localhost:3000>; the API gateway listens on
<http://localhost:8080> (`/healthz`, `/readyz` at the root, API under
`/api/v1`).

## Usage

```sh
make build       # build all backend modules and the frontend
make test        # backend coverage-gated tests + frontend vitest
make typecheck   # go vet + tsc --noEmit
make lint        # gofmt + go vet + frontend ESLint
```

Backend tests currently use fakes and require no external services; real
Cassandra/Kafka integration tests are planned per `docs/09-testing-strategy.md`.

## Documentation

`docs/` contains the normative specifications: requirements, features, data
model, API specification, UI/UX design, tech stack, testing strategy, and
deployment/operations guides. Read [`AGENTS.md`](AGENTS.md) for contributor
conventions — financial integrity rules (idempotent transfers, saga
compensation, no double-spend) are non-negotiable.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

This project is licensed under the [GPL-3.0 License](LICENSE).
