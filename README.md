# HACKPRO — Assessment & Codeathon Platform

A full-stack, proctored technical assessment and competitive programming platform built for 600+ concurrent candidates across MCQ, Fill-in-the-Blanks, and multi-language Coding rounds.

For a deep dive into system boundaries, compiler sandboxing, proctoring telemetry, and the testing pyramid, see [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md).

## Monorepo Layout

```text
codeathon-main/
├── backend/                   # Node.js (ESM) + Express + Socket.IO + MongoDB/Redis
├── frontend/
│   ├── student-web/           # Next.js 14 — Student Assessment & AI Proctor Portal (port 3000)
│   └── admin-web/             # Next.js 14 — Admin Console, Reports & Live Monitor (port 3001)
├── packages/
│   ├── shared/                # Zod schemas, status constants, shared TS types
│   ├── ui-tokens/             # Tailwind Sapphire Blue design tokens
│   ├── tsconfig/              # Shared TypeScript configurations
│   └── eslint-config/         # Shared ESLint rules
└── docs/ARCHITECTURE.md       # Complete engineering & architecture guide
```

## Quick Start

### Prerequisites
- Node.js >= 20
- npm >= 9

### Install & Build Shared Types
```bash
npm install
npm --workspace=@codeathon/shared run build
```

### Environment Configuration
Copy `.env.example` files and fill in your credentials (`backend/.env`, `frontend/student-web/.env.local`, `frontend/admin-web/.env.local`).

### Seed Database
```bash
npm run seed
```

### Development
```bash
npm run dev              # Runs backend (5000), student-web (3000), and admin-web (3001)
```

## Testing & Verification

Run all workspace unit, contract, security, load, and integration suites plus TypeScript checks:

```bash
npm test
```

Individual workspace commands:
- **Shared Schema Contracts:** `npm --workspace=@codeathon/shared test`
- **Backend Unit, Integration, Security & Compiler Load (Jest):** `npm --workspace=codeathon-backend test`
- **Student Portal (TypeScript + Unit Tests):** `npm --workspace=student-web test`
- **Admin Console (TypeScript):** `npm --workspace=admin-web test`

## Health & API Docs
- **Health Check:** `GET /api/health` (DB, Redis, memory, and compiler queue metrics)
- **Readiness Probe:** `GET /api/health/ready`
- **Swagger UI:** `http://localhost:5000/api/docs`
