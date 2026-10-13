import { Injectable } from "@nestjs/common";
import { z, type ZodType } from "zod";

export const PluginManifestSchema = z
  .object({
    id: z.string().regex(/^[a-z][a-z0-9.-]{2,63}$/u),
    version: z.string().regex(/^\d+\.\d+\.\d+$/u),
    providerType: z.enum([
      "builtin",
      "google-calendar",
      "moodle",
      "gmail",
      "drive",
    ]),
    capabilities: z.array(z.string().min(1).max(80)).max(32),
    effect: z.enum(["read", "write"]),
    timeoutMs: z.number().int().min(50).max(60_000),
    maxRetries: z.number().int().min(0).max(3),
    enabled: z.boolean(),
    secretRefs: z.array(z.string().regex(/^[A-Z][A-Z0-9_]{1,63}$/u)).max(16),
    allowedExternalHosts: z.array(z.string().min(1).max(253)).max(16),
  })
  .strict()
  .superRefine((manifest, context) => {
    if (manifest.effect === "write" && manifest.maxRetries !== 0) {
      context.addIssue({
        code: "custom",
        message: "Write plugins cannot be retried automatically.",
        path: ["maxRetries"],
      });
    }
    if (
      manifest.providerType === "builtin" &&
      manifest.allowedExternalHosts.length > 0
    ) {
      context.addIssue({
        code: "custom",
        message: "Built-in plugins cannot declare external hosts.",
        path: ["allowedExternalHosts"],
      });
    }
  });

export type PluginManifest = z.infer<typeof PluginManifestSchema>;

export interface PluginExecutionContext {
  ownerId: string;
  signal: AbortSignal;
}

export interface SystemPlugin {
  manifest: PluginManifest;
  inputSchema: ZodType;
  outputSchema: ZodType;
  execute(input: unknown, context: PluginExecutionContext): Promise<unknown>;
}

export class PluginExecutionError extends Error {
  constructor(
    readonly code:
      | "PLUGIN_NOT_FOUND"
      | "PLUGIN_UNAVAILABLE"
      | "PLUGIN_INPUT_INVALID"
      | "PLUGIN_OUTPUT_INVALID"
      | "PLUGIN_TIMEOUT"
      | "PLUGIN_CANCELLED"
      | "PLUGIN_EXECUTION_FAILED",
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "PluginExecutionError";
  }
}

@Injectable()
export class PluginRegistry {
  private readonly plugins = new Map<string, SystemPlugin>();

  constructor(plugins: readonly SystemPlugin[] = []) {
    for (const plugin of plugins) this.register(plugin);
  }

  register(plugin: SystemPlugin): void {
    const manifest = PluginManifestSchema.safeParse(plugin.manifest);
    if (!manifest.success) {
      throw new Error("Plugin manifest is invalid.");
    }
    if (this.plugins.has(manifest.data.id)) {
      throw new Error(`Plugin '${manifest.data.id}' is already registered.`);
    }
    this.plugins.set(manifest.data.id, {
      manifest: manifest.data,
      inputSchema: plugin.inputSchema,
      outputSchema: plugin.outputSchema,
      execute: plugin.execute.bind(plugin),
    });
  }

  catalog(): PluginManifest[] {
    return [...this.plugins.values()]
      .map(({ manifest }) => ({ ...manifest }))
      .sort((left, right) => left.id.localeCompare(right.id));
  }

  async invoke(
    pluginId: string,
    ownerId: string,
    rawInput: unknown,
    signal?: AbortSignal,
  ): Promise<unknown> {
    if (!z.uuid().safeParse(ownerId).success) {
      throw new PluginExecutionError(
        "PLUGIN_INPUT_INVALID",
        "Plugin owner is invalid.",
      );
    }
    const plugin = this.plugins.get(pluginId);
    if (!plugin) {
      throw new PluginExecutionError(
        "PLUGIN_NOT_FOUND",
        "Plugin is not registered.",
      );
    }
    if (!plugin.manifest.enabled) {
      throw new PluginExecutionError(
        "PLUGIN_UNAVAILABLE",
        "Plugin is disabled.",
      );
    }
    const input = plugin.inputSchema.safeParse(rawInput);
    if (!input.success) {
      throw new PluginExecutionError(
        "PLUGIN_INPUT_INVALID",
        "Plugin input is invalid.",
      );
    }
    if (signal?.aborted) {
      throw new PluginExecutionError(
        "PLUGIN_CANCELLED",
        "Plugin call was cancelled.",
      );
    }

    const attempts =
      plugin.manifest.effect === "read" ? plugin.manifest.maxRetries + 1 : 1;
    let lastError: unknown;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      let onCallerAbort: (() => void) | undefined;
      try {
        const timeout = new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(
              new PluginExecutionError("PLUGIN_TIMEOUT", "Plugin timed out."),
            );
          }, plugin.manifest.timeoutMs);
        });
        const cancellation = signal
          ? new Promise<never>((_resolve, reject) => {
              onCallerAbort = () => {
                controller.abort();
                reject(
                  new PluginExecutionError(
                    "PLUGIN_CANCELLED",
                    "Plugin call was cancelled.",
                  ),
                );
              };
              signal.addEventListener("abort", onCallerAbort, { once: true });
              if (signal.aborted) onCallerAbort();
            })
          : null;
        const execution = plugin.execute(input.data, {
          ownerId,
          signal: controller.signal,
        });
        const result = await Promise.race([
          execution,
          timeout,
          ...(cancellation ? [cancellation] : []),
        ]);
        const output = plugin.outputSchema.safeParse(result);
        if (!output.success) {
          throw new PluginExecutionError(
            "PLUGIN_OUTPUT_INVALID",
            "Plugin output is invalid.",
          );
        }
        return output.data;
      } catch (error) {
        lastError = error;
        if (
          error instanceof PluginExecutionError &&
          (error.code === "PLUGIN_OUTPUT_INVALID" ||
            error.code === "PLUGIN_CANCELLED")
        ) {
          throw error;
        }
        if (attempt + 1 < attempts) continue;
      } finally {
        if (timer !== undefined) clearTimeout(timer);
        if (onCallerAbort) {
          signal?.removeEventListener("abort", onCallerAbort);
        }
      }
    }
    if (lastError instanceof PluginExecutionError) throw lastError;
    throw new PluginExecutionError(
      "PLUGIN_EXECUTION_FAILED",
      "Plugin execution failed.",
      { cause: lastError },
    );
  }
}
