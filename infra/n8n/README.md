# Optional local n8n runtime

n8n is not required by the accepted P07/P08 architecture (see ADR-0006). Node-RED
is the selected local queue-flow runtime. This n8n package and its local state are
retained as a stopped optional fallback; it does not satisfy G07.

This is a development-only n8n instance pinned to `2.42.4`. It binds to
`127.0.0.1:5678`; it is not exposed to the LAN or Internet. Its database,
generated encryption key, and user state are stored under the ignored
`.local-user` directory on D:. The launcher also puts process temp files under
`D:\GF_web_APP\.cache\n8n-temp`.

Install dependencies with an npm cache and temporary directory on D:, then run
`start-local.ps1`:

```powershell
$env:TEMP = 'D:\GF_web_APP\.cache\n8n-temp'
$env:TMP = $env:TEMP
npm --cache 'D:\GF_web_APP\.cache\npm-n8n' ci --prefix 'D:\GF_web_APP\infra\n8n'
& 'D:\GF_web_APP\infra\n8n\start-local.ps1'
```

Open `http://127.0.0.1:5678` and complete n8n's local owner setup. Do not put
API tokens, gateway credentials, or credentials in exported workflows. The
runtime does not save workflow execution payloads, and telemetry/version
notifications are disabled.

This local runtime can verify local workflow behavior. It does not by itself
prove G07's cloud-runtime-to-home-gateway acceptance criterion.
