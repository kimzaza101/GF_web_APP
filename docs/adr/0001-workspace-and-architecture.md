# ADR-0001: Workspace root and architecture baseline

- Status: Accepted for P00/P01; orchestration runtime portion superseded by ADR-0006
- Date: 2026-10-07
- Source: `AI_Personal_Secretary_Complete_Blueprint.md`, `AI_Secretary_Execution_Plan_TH.md`, latest user instruction

## Decision

- Use `D:\GF_web_APP` as the repository/workspace root; do not create a nested `ai-secretary/` directory.
- Preserve Ionic + Angular + Capacitor, NestJS, Supabase, Ollama and Live2D as the selected stack. Node-RED is the active local queue-flow runtime under ADR-0006; n8n remains an optional fallback.
- Keep the original `model/` folder unchanged.
- Keep source, package dependencies, downloads, temp, caches, logs and build output on D:. Use existing executables on C: only as read-only tools; do not install or persist configuration on C:.
- Core API/CRUD health remains independent from AI and Docker availability.
- Do not select or mutate any hosted Supabase project during P00/P01.

## Evidence and consequences

Workspace was not a Git repository and had no source code. Current Node 24.18.0 satisfies official Angular 22 and Nest CLI requirements. Docker daemon is unavailable; Supabase local config can be prepared, but local stack evidence is blocked. Two pre-existing hosted projects appeared inactive and unlinked in the local CLI profile; neither is designated for this application.
