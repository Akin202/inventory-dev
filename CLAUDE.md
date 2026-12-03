# inventory.dev

Context first, then expert persona: follow `../../../.agents/rules/15-context-and-persona.md` and `../../../AGENTS.md`.

## What this is

Internal FlagIQ developer inventory, linked account/subscription registry, and AES-256-GCM encrypted environment key vault (`org_id` scoped for future external extension).

## Commands

```bash
npm run dev        # local server on port 3004
npm run typecheck  # tsc --noEmit
npm run lint       # eslint
npm run test       # vitest run
npm run build      # next build
```

## Non-negotiable rules

1. Dedicated Supabase project only. Never reuse `flag-school`, `webinar-tickets`, or client DBs.
2. Never store plaintext secrets in Postgres, git, client props, or logs. All secrets go through `src/lib/crypto/secrets.ts` using `ENCRYPTION_MASTER_KEY` and per-org wrapped DEK.
3. Every secret reveal or `.env` export must pass `requireProjectAccess` / `requireOrgAdmin` and insert an `audit_logs` row first.
4. Store subscription amounts in minor integer units (`amount_minor`, kobo/cents). Convert only at display time.
5. Keep git author `FlagIQ <kevinaki2000@gmail.com>` on `github-akin202` when a remote is wired.
