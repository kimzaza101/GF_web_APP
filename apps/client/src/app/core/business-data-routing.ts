import type { RuntimeConfig } from "./runtime-config";

export interface BusinessDataRoute {
  backend: RuntimeConfig["systemDataBackend"];
  path: string;
}

export function resolveBusinessDataRoute(
  backend: RuntimeConfig["systemDataBackend"],
  supabasePath: string,
  localPath: string,
): BusinessDataRoute {
  return backend === "local"
    ? { backend, path: localPath }
    : { backend, path: supabasePath };
}
