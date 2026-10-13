import { inject } from "@angular/core";
import type { CanActivateChildFn, CanActivateFn } from "@angular/router";
import { Router } from "@angular/router";

import { AuthService } from "./auth.service";
import { DeviceSessionService } from "./device-session.service";
import { requiresPairedDeviceSession } from "./device-session-route-policy.mjs";
import { RUNTIME_CONFIG } from "./runtime-config";

export const publicSignupGuard: CanActivateFn = () => {
  const config = inject(RUNTIME_CONFIG);
  if (config.publicSignupEnabled) return true;
  return inject(Router).createUrlTree(["/login"], {
    queryParams: { signupDisabled: "true" },
  });
};

export const requireAuthGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const deviceSessions = inject(DeviceSessionService);
  const router = inject(Router);

  try {
    if (await auth.getVerifiedUser()) return true;
  } catch {
    // Fail closed when Auth cannot confirm the persisted session.
  }
  try {
    if (await deviceSessions.getAccessToken()) return true;
  } catch {
    // An expired or revoked paired session must not authorize the app shell.
  }
  return router.createUrlTree(["/login"], {
    queryParams: { returnUrl: state.url },
  });
};

export const requireDeviceSessionGuard: CanActivateChildFn = async (
  _route,
  state,
) => {
  const config = inject(RUNTIME_CONFIG);
  const router = inject(Router);
  if (!requiresPairedDeviceSession(config.systemDataBackend, state.url)) {
    return true;
  }

  const deviceSessions = inject(DeviceSessionService);
  try {
    if (await deviceSessions.getAccessToken()) return true;
  } catch {
    // Keep a paired client on the requested page when only the network is down.
    if (deviceSessions.paired()) return true;
  }
  return router.createUrlTree(["/settings"]);
};

export const publicOnlyGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const deviceSessions = inject(DeviceSessionService);
  const router = inject(Router);
  try {
    if (await auth.getVerifiedUser()) return router.createUrlTree(["/home"]);
  } catch {
    // Public Auth routes stay available while the Auth service is offline.
  }
  try {
    if (await deviceSessions.getAccessToken())
      return router.createUrlTree(["/home"]);
  } catch {
    // Keep pairing available when the device session is unavailable.
  }
  return true;
};
