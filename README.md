# FieldProof — Evidence, Validation, Review

> **Built for Cosmo Hacks 2026 · Theme: Tech for Student & Community Life**
> Submitter: _add your name, school/college, and division (Middle/High School 13–18 or College+) before submitting on Devpost._

## The problem

School eco-clubs, student citizen-science teams and local community groups now record
biodiversity observations (birds, plants, insects) on their campus, in parks and around
their neighbourhood. The enthusiasm is real — but so is the data-quality problem:

- Photos with no location, wrong dates, or duplicates of the same encounter
- Records outside the species' season or region, submitted by honest beginners
- No way for a teacher, club mentor or volunteer reviewer to tell **which records are
  trustworthy, which just need better evidence, and why** — without checking every record by hand

Existing platforms either accept everything or hide their decisions behind a single score.
Students learn nothing from a red/green verdict.

## The solution — FieldProof

FieldProof is an **explainable validation and human-review workflow** for student and
community biodiversity observations:

1. **Evidence** — photos, place, time and observer are preserved exactly as submitted.
2. **Validation** — configurable rules raise *explainable* flags (missing photo, location
   outside the project boundary, seasonal conflict, possible duplicate, …). **Nothing is
   auto-rejected.**
3. **Review** — a human reviewer works a queue ordered by uncertainty and importance,
   and records a decision *with a reason*: verify, reject, request evidence, keep
   unresolved, or mark disputed.
4. **Trustworthy dataset** — verified, rejected, unresolved and disputed records stay
   distinguishable forever. Evidence quality, location consistency and independent
   corroboration are shown as **separate dimensions**, never merged into one trust score.

For students this is also a learning tool: every flag explains *what to fix next time*,
so a club's second survey is better than its first.

> FieldProof does not identify species and makes no claim about biodiversity-validation
> standards. It makes the evidence behind each record visible so humans can decide.

## Features

| Page | What it does |
|---|---|
| **Command Center** | Project KPIs, records grouped by what a reviewer must do, evidence-dimension distribution, live activity feed |
| **Explorer** | Filterable table/map of all observations with status, flags and priority |
| **Inspector** | One record in full: photos, map, each validation flag explained, review history |
| **Review Studio** | Queue grouped as duplicates / location conflicts / unusual findings / timing / evidence gaps / fast-track, with one-click decisions and shared explanations |
| **Submit** | Students/contributors submit a new observation (photo, taxon, place, time) and see it validated |
| **Report** | Exportable summary of a project's trustworthy dataset |
| **Settings** | Admins edit validation rules, regions and roles — re-running rules preserves earlier validation runs |
| **Audit** | Full trail of who decided what, when, and why |

- **Roles:** contributor (submit/inspect), reviewer (record decisions), admin (rules, roles)
- **Live updates:** Supabase Realtime keeps the queue current; polling fallback when offline
- **Demo data:** 100 seeded observations with deliberate problems (duplicates, bad
  coordinates, seasonal conflicts…) so every flag and review path can be explored safely

## Tech stack

- **Frontend:** React 19 + TypeScript + Vite, React Router, Tailwind CSS 4, Framer Motion,
  Recharts, MapLibre GL (maps)
- **Backend:** Vercel Functions (`api/*.js`) — observations, validation engine, reviews,
  reports, rules, users, audit
- **Database/auth:** MySQL (`mysql2`) in temporary local mode behind a Supabase-compatible shim; Supabase (Postgres + Auth + Realtime) is the submitted configuration — see the note under Environment variables

## Run it locally

```bash
npm install
cp .env.example .env.local   # fill in your Supabase keys (see below)
npm run dev                  # http://localhost:5173
```

The `/api/*` functions run on Vercel — for local API calls use `vercel dev`, or deploy
to Vercel and point the frontend at the deployment. To bootstrap demo data on an empty
database, call (in order): `/api/seed?step=base`, `?step=ingest`, `?step=reviews`, `?step=rules`.

### Environment variables

| Variable | Where | Required |
|---|---|---|
| `MYSQL_HOST/PORT/USER/PASSWORD/DATABASE`, `AUTH_SECRET` | Server (temporary MySQL mode) | Yes, locally |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Browser (Supabase mode) | When Supabase is restored |
| `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Server only (never commit) | When Supabase is restored |
| `VITE_GOOGLE_CLIENT_ID`, `VITE_GOOGLE_AUTH_PROXY` | Browser | Optional (Google sign-in, Supabase mode) |

> **Temporary MySQL mode (local exploration):** the app currently runs on MySQL behind a
> Supabase-compatible shim (`api/db-client.js`, `src/lib/supabase.ts`) — same REST API,
> email/password auth from MySQL, polling instead of realtime, Google sign-in disabled.
> Run `npm run mysql:init`, then seed via `/api/seed?step=base|ingest|reviews|rules`.
> Restoring Supabase later = revert those two files (see commit `a46dfc5`) and set the
> Supabase env vars above. MySQL mode is for local dev; Vercel deploys need a reachable MySQL host.

## Demo accounts

Click one on the sign-in screen to auto-fill, then **Sign in**:

| Role | Email | Password |
|---|---|---|
| Admin | `admin@fieldproof.demo` | `FieldProof-demo-2026` |
| Reviewer | `reviewer@fieldproof.demo` | `FieldProof-demo-2026` |
| Contributor | `observer@fieldproof.demo` | `FieldProof-demo-2026` |

## How the validation works (simplified)

Each observation is checked against project rules on separate dimensions —
**evidence completeness**, **location consistency**, **independent corroboration**,
**reviewer verification** — and grouped for reviewers (duplicates, location conflicts,
unusual findings, timing questions, evidence gaps, fast-track, standard). Flags carry a
severity and a plain-language explanation. Reviewers see the evidence and the flags,
then decide; validation never overrules a human.

## Prior work & AI disclosure

- The initial codebase was scaffolded with AI assistance before this repository was
  created; development, theme reframing, submission documentation and testing for
  Cosmo Hacks 2026 were done specifically for this hackathon and are visible in this
  repo's commit history from that point on. _Update this section to accurately list
  any code written before Dec 19, 2026._
- AI tools were used for code generation/refactoring and copy drafting. All submitted
  code was reviewed by the submitter(s), who can explain the architecture, validation
  engine and technical decisions in the demo. Demo photos are derived stock images and
  all seed data is labelled demo data — nothing here is a real biodiversity finding.

## Links

- Live demo: _add your Vercel URL before submitting_
- Video demo: _add your 2–3 minute demo link (start by stating your division)_
