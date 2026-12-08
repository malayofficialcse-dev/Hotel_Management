# ðŸ¨ Enterprise Hotel Management Platform â€” Architecture Blueprint
### Polyglot Microservices (NestJS + Go + PostgreSQL + MongoDB + Redis + RabbitMQ + gRPC + Kubernetes)

The current service topology is shown in the Mermaid diagram below.

---

## 1. Enterprise Technology Matrix

| Layer / Service | Technology | Database / State Store | ORM / Driver | Protocols / Ports |
| :--- | :--- | :--- | :--- | :--- |
| **API Gateway** | **NestJS** | â€” | â€” | HTTP REST (`:8000`), Rate Limiting, Reverse Proxy |
| **Authentication** | **NestJS** | **PostgreSQL** (`hotel_auth_db`) | **Prisma** | HTTP (`:8001`), Redis |
| **Guest / User Management** | **NestJS** | **PostgreSQL** (`hotel_users_db`) | **Prisma** | HTTP (`:8002`), Profiles, KYC, Preferences |
| **Unified Operations** | **Node.js + Express** | **MongoDB** (`hotel_catalog`, `hotel_departments`, `hotel_housekeeping`, `hotel_reviews`, `hotel_restaurants`) + **PostgreSQL** (`hotel_operations_db`) | **Mongoose + Prisma** | REST (`:8020`), all seven domain APIs in one process |
| **Booking Engine** | **Go (Golang)** | **PostgreSQL** (`hotel_bookings_db`) | **pgx / sqlc** | HTTP (`:8005`), gRPC (`:50051`), Redis Distributed Lock |
| **Payment & Invoicing** | **NestJS** | **PostgreSQL** (`hotel_payments_db`) | **Prisma** | HTTP (`:8006`), Stripe Webhooks, Ledgers |
| **Notifications** | **Go (Golang)** | **MongoDB / PostgreSQL** | **pgx / Mongoose** | HTTP (`:8010`), gRPC (`:50052`), RabbitMQ Consumer |
| **Analytics & Reporting** | **Go (Golang)** | **PostgreSQL / ClickHouse** | **pgx / sqlc** | HTTP (`:8011`), Occupancy, ADR, RevPAR metrics |
| **Distributed Cache & Locks**| **Redis 7** | In-Memory Cluster | `ioredis` / `go-redis` | Port `:6379`, 10-Min Hold TTL, `SET NX EX` locks |
| **Message Broker** | **RabbitMQ** | Disk-Backed AMQP | `amqplib` / `amqp091-go`| Ports `:5672`, Management UI `:15672` |
| **Internal RPC** | **gRPC** | Protocol Buffers (`proto/`) | Go service interfaces | Used by remaining booking and notification components |
| **Containerization** | **Docker** | Multi-Stage Alpine Builds | â€” | OCI compliant container images |
| **Orchestration** | **Kubernetes (K8s)**| Namespaced Manifests (`k8s/`) | â€” | Ingress-NGINX, Horizontal Pod Autoscalers (HPA) |
| **CI/CD Pipeline** | **GitHub Actions**| Automated CI/CD (`.github/`) | â€” | Build, Vet, Test, Container Push, Cluster Rollout |

---

## 2. Microservice Topology & Event-Driven Architecture

```mermaid
flowchart TD
    subgraph ClientLayer["Client & Edge Layer (Vercel)"]
        Web["Next.js 15 Web Application\n(Port 3000 / Vercel Edge)"]
        AdminApp["Pastel Admin Dashboard\n(Occupancy, Staff, Housekeeping)"]
    end

    subgraph GatewayLayer["API Gateway Layer (NestJS - Port 8000)"]
        GW["API Gateway\n- Central JWT Verification\n- Rate Limiting & Helmet\n- Reverse Proxy Routing"]
    end

    subgraph TypeScriptServices["TypeScript Services (NestJS + Express)"]
        AuthSvc["Auth Service\n(NestJS + Prisma) :8001"]
        UserSvc["Guest Management\n(NestJS + Prisma) :8002"]
        OperationsSvc["Operations Service\nHotels, rooms, departments, employees, housekeeping, reviews, restaurants\n(Express + Mongoose / Prisma) :8020"]
        PaySvc["Payment Service\n(NestJS + Prisma) :8006"]
    end

    subgraph GoServices["High-Performance Go Microservices"]
        BookingSvc["Booking Engine (Go)\n- Distributed Locking (Redlock)\n- 10-Min Hold State Machine\n- Port :8005 / gRPC :50051"]
        NotifSvc["Notification Service (Go)\n- RabbitMQ Event Consumer\n- SMS / Email / Push Worker\n- Port :8010 / gRPC :50052"]
        AnalyticsSvc["Analytics Service (Go)\n- Financial & KPI Aggregation\n- Port :8011"]
    end

    subgraph EventBroker["Async Message Broker (RabbitMQ)"]
        RabbitMQ{{"RabbitMQ Event Bus (:5672)\nTopics include booking.held and payment.succeeded"}}
    end

    subgraph StorageLayer["Data & Persistence Layer"]
        PG[("PostgreSQL 16 Cluster\n- hotel_auth_db\n- hotel_users_db\n- hotel_bookings_db\n- hotel_payments_db\n- hotel_operations_db")]
        Mongo[("MongoDB 7\n- hotel_catalog\n- hotel_departments\n- hotel_housekeeping\n- hotel_reviews\n- hotel_restaurants")]
        RedisMaster[("Redis 7 In-Memory Cluster\n- Room Distributed Locks\n- 10-Minute Cart Holds (TTL: 600s)\n- Catalog Cache")]
    end

    %% Client flows
    Web --> GW
    AdminApp --> GW

    %% Gateway routes
    GW -->|/api/v1/auth| AuthSvc
    GW -->|/api/v1/users| UserSvc
    GW -->|/api/v1/hotels, rooms, offers| OperationsSvc
    GW -->|/api/v1/restaurants| OperationsSvc

    GW -->|/api/v1/bookings| BookingSvc
    GW -->|/api/v1/payments| PaySvc
    GW -->|/api/v1/employees, departments, housekeeping, reviews| OperationsSvc



    GW -->|/api/v1/analytics| AnalyticsSvc

    %% Internal service communication
    BookingSvc -.->|REST inventory and availability| OperationsSvc
    OperationsSvc -.->|booking availability lookup| BookingSvc
    PaySvc -.->|Booking confirmation| BookingSvc

    %% Data Connections
    AuthSvc --> PG
    UserSvc --> PG
    BookingSvc --> PG
    PaySvc --> PG
    OperationsSvc --> PG
    OperationsSvc --> Mongo

    BookingSvc --> RedisMaster

    %% Event Bus Connections
    BookingSvc -->|Publish booking.held| RabbitMQ
    PaySvc -->|Publish payment.succeeded| RabbitMQ
    RabbitMQ -->|Consume events| NotifSvc
    RabbitMQ -->|Consume metrics| AnalyticsSvc
```

---

## 3. High-Concurrency Booking & Payment Flow

```mermaid
sequenceDiagram
    autonumber
    actor Guest as Guest (Next.js App)
    participant GW as API Gateway (NestJS)
    participant Booking as Booking Engine (Go)
    participant Room as Room Service (Express + MongoDB)
    participant Redis as Redis (Distributed Lock)
    participant PG as PostgreSQL (hotel_bookings_db)
    participant Pay as Payment Service (NestJS)
    participant Rabbit as RabbitMQ (Event Bus)
    participant Notif as Notification Worker (Go)

    Guest->>GW: POST /api/v1/bookings/hold (Room, Dates, Guest Info)
    GW->>Booking: Forward Request (with Auth context)

    Booking->>Redis: Acquire Distributed Lock: lock:room:{roomId}:{dates} (TTL 5s)
    alt Lock Failed
        Booking-->>Guest: 409 Conflict ("Room in reservation checkout by another guest")
    else Lock Acquired
        Booking->>PG: Count overlapping active stays
        Booking->>Room: GET /internal/rooms/{roomTypeId}/inventory
        Room-->>Booking: Inventory and authoritative room price
        Booking->>Booking: Reject if requested inventory is unavailable
        Booking->>PG: INSERT booking (status: 'PENDING_PAYMENT', expires_at: NOW() + 10m)
        Booking->>Redis: Set 10-Minute Cart Hold (TTL: 600s)
        Booking->>Redis: Release Distributed Lock
        Booking->>Rabbit: Publish event: "booking.held"
        Booking-->>Guest: 201 Created (bookingCode, countdown: 600s, totalPrice)
    end

    Guest->>GW: POST /api/v1/payments/intent (bookingId, amount)
    GW->>Pay: Forward payment intent request
    Pay-->>Guest: Return Stripe clientSecret
    Guest->>GW: Submit payment confirmation
    GW->>Pay: Forward payment confirmation
    Pay->>PG: Record Payment (status: 'SUCCESS')
    Pay->>Booking: POST /api/v1/bookings/{id}/confirm
    Booking->>PG: UPDATE booking SET status = 'CONFIRMED'
    Booking->>Redis: Invalidate hold key
    Booking->>Rabbit: Publish event: "booking.confirmed"
    Rabbit-)Notif: Consume "booking.confirmed"
    Notif-)Guest: Send Email & WhatsApp Confirmation Ticket with QR Pass
```

---

## 3D. Restaurant Orders & Table Requests

The customer restaurant menu supports dine-in and takeaway orders, with totals
recalculated from current MongoDB menu prices. Orders are stored in the
`hotel_restaurants` database and move through `NEW`, `ACCEPTED`, `PREPARING`,
`READY`, and `COMPLETED` (or `REJECTED` / `CANCELLED`). Payment is collected at
the restaurant and can be marked paid by hotel staff; no online food payment is
created.

Customers can also request a table for a future date and time. Requests remain
`PENDING` until hotel staff confirm or decline them. Customers can review their
own order and reservation history and cancel eligible requests. Staff transaction
lists and updates are restricted to their assigned hotel.

These workflows use the operations service through the gateway:
`POST /api/v1/restaurants/:id/orders`,
`POST /api/v1/restaurants/:id/reservations`,
`GET /api/v1/restaurants/orders/mine`,
`GET /api/v1/restaurants/reservations/mine`, and staff endpoints under
`/api/v1/restaurants/admin`.

## 3B. Customer Google Sign-In & Sign-Up (OAuth 2.0 + PKCE + OIDC) Architecture

StayEase implements **OAuth 2.0 Authorization Code Flow with PKCE (`S256`) and OpenID Connect (`id_token`) verification** for customer Sign-In and Sign-Up with Google:

```mermaid
sequenceDiagram
    autonumber
    actor Guest as Customer Browser (Next.js :3000)
    participant GW as API Gateway (NestJS :8000)
    participant Auth as Auth Service (NestJS :8001)
    participant Redis as Redis Cache (:6379)
    participant Google as Google Identity (OAuth 2.0 / OIDC)
    participant AuthDB as PostgreSQL (hotel_auth_db)
    participant UserSvc as User Service (NestJS :8002)
    participant UserDB as PostgreSQL (hotel_users_db)

    Guest->>GW: Click "Continue with Google" -> GET /api/v1/auth/google/url?returnUrl=...
    GW->>Auth: Proxy /api/v1/auth/google/url
    Auth->>Auth: Generate PKCE (code_verifier, S256 code_challenge) + nonce
    Auth->>Redis: SET oauth:google:state:{nonce} (EX 600s)
    Auth-->>Guest: Return AES-256-GCM sealed state + Google Consent URL

    Guest->>Google: Redirect browser to accounts.google.com/o/oauth2/v2/auth
    Google-->>Guest: Consent approved -> Redirect /auth/google/callback?code=...&state=...

    Guest->>GW: POST /api/v1/auth/google/callback { code, state }
    GW->>Auth: Forward callback payload
    Auth->>Auth: Decrypt/verify AES-256-GCM state & expiry
    Auth->>Redis: DEL oauth:google:state:{nonce} (single-use replay guard)
    Auth->>Google: Exchange code + code_verifier at oauth2.googleapis.com/token
    Google-->>Auth: Return OIDC id_token
    Auth->>Google: Verify id_token signature (JWKS), aud, iss & email_verified=true
    Auth->>AuthDB: Find by google_id or email; auto-create CUSTOMER or link Google account
    Auth->>AuthDB: Store hashed refresh_token (7d TTL)
    Auth->>UserSvc: POST /internal/users/sync (id, email, name, avatarUrl)
    UserSvc->>UserDB: Upsert user_profiles
    Auth-->>Guest: Issue StayEase accessToken (15m) + refreshToken (7d) + user profile
    Guest->>Guest: Save session in localStorage & redirect to returnUrl
```

---

## 3C. User Service Database Sharding, Read Replicas & Zero-Data-Loss Migration

`user-service` scales horizontally via **FNV-1a Consistent Hashing (`128` virtual nodes/shard, partition key = `userId`)** with **Primary + Streaming Read Replicas** per shard and zero-data-loss protection for existing records in `DATABASE_URL`:

```mermaid
flowchart TD
    Req["User Service (NestJS :8002)"] --> Router["ShardRouterService\n(FNV-1a Consistent Hash Ring · 128 vnodes/shard)"]

    Router -->|"Reads (round-robin healthy replica;\nRYOW window 3s pins to Primary)"| S0R["Shard 0 Read Replica(s)\n(SHARD_0_REPLICA_URLS)"]
    Router -->|"Writes / Fallback on replica error"| S0P[("Shard 0 Primary\n(Legacy DATABASE_URL / SHARD_0_PRIMARY_URL)")]
    S0P -.->|"Streaming WAL Replication"| S0R

    Router -->|"Reads (round-robin healthy replica;\nfailover to Shard 1 Primary)"| S1R["Shard 1 Read Replica(s)\n(SHARD_1_REPLICA_URLS)"]
    Router -->|"Writes / Lazy Copy-on-Write Migration"| S1P[("Shard 1 Primary\n(SHARD_1_PRIMARY_URL)")]
    S1P -.->|"Streaming WAL Replication"| S1R

    S1P -.->|"Dual-Read Fallback & Lazy Copy\n(preserves all unmigrated Shard 0 users/wishlists)"| S0P
```

### Zero-Data-Loss Guarantees
1. **Shard 0 Compatibility:** Existing `DATABASE_URL` automatically acts as `shard-0` Primary—no data is moved or deleted when enabling sharding.
2. **Dual-Read Fallback:** If a read targets Shard `N` (`N > 0`) and the profile has not been migrated yet, `UserRepository` transparently falls back to `shard-0`.
3. **Lazy Copy-on-Write:** Before mutating an unmigrated user on Shard `N`, `ensureMigratedToTargetShard()` copies `user_profiles`, `wishlist_items`, and `user_preferences` into Shard `N` transactionally without deleting Shard `0`.
4. **Non-Destructive Batch Resharding:** `npm run shard:migrate` runs `CREATE TABLE IF NOT EXISTS`, copies all rows idempotently, and verifies row counts across shards (`--prune-source` stays disabled unless `--confirm-verified` is also supplied).

---

## 4. Local Orchestration (Docker Compose)

Start the containerized data stores and services with Docker Compose:

```powershell
docker compose -f services\docker-compose.yml up --build

# Check running services
docker compose -f services\docker-compose.yml ps

# Stop containers without removing persisted database volumes
docker compose -f services\docker-compose.yml down
```

For local development without containers, `npm run services:up` and
`npm run services:down` run the repository's Windows service scripts:

```powershell
npm run services:up
npm run services:down
```

---

## 5. Kubernetes Production Deployment (`k8s/`)

The checked-in Kubernetes files are legacy scaffolding, not a production-ready
deployment for the current service map. They do not yet define the complete
service set, secrets, database resources, or validated service configuration.
Reconcile and test those manifests in a non-production cluster before deploying.

```bash
kubectl apply -f k8s/namespace.yaml
kubectl apply -f k8s/configmap.yaml
kubectl apply -f k8s/services-deployments.yaml
```

---

## 6. Continuous Integration & Deployment (GitHub Actions)

The `.github/workflows/ci-cd.yml` file is a deployment scaffold that needs
alignment with the current service languages, image build contexts, and
Kubernetes manifests before it can be used as a release pipeline. Run the
frontend build, service builds/tests, and Compose validation locally until that
workflow is corrected and verified.
