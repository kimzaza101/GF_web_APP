# Supabase CLI workspace

`infra/` is the Supabase CLI work directory; the CLI-managed folder is `infra/supabase/`.

```powershell
supabase --workdir infra status
supabase --workdir infra migration new task-schema
```

Do not run `supabase start` until the Docker daemon responds and its data location is confirmed on D:. No project is linked. Do not link or deploy to a hosted Supabase project unless the user designates one. P01 contains no application migration; API/schema drafts live in `../docs/contracts/`.

The generated CLI config currently targets PostgreSQL 17 and does not enable automatic Data API grants for newly created public objects. Define grants and RLS together in each later migration. Do not expose the local stack to external traffic.
