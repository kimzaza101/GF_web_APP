# Docker cache cleanup — 2026-10-13 00:51 ICT

Removed four Docker images that had zero container references: Supabase Logflare 1.45.6, Vector 0.53.0-alpine, pg_prove 3.36, and imgproxy v3.8.0. Docker image accounting decreased from 19 images / 18.29 GiB with 1.444 GiB reclaimable to 15 images / 16.85 GiB with no reclaimable image cache.

All **21** containers remain running, including both local Supabase projects and Open WebUI. No container, volume, database, or build cache was removed. The six volumes remain; Docker reports 84.26 MiB in two unlinked, project-labeled Edge Runtime volumes, which were retained as project data. Docker's root is /var/lib/docker; host filesystem compaction was not measured.
