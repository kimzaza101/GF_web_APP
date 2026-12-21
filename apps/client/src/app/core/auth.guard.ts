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
  const config = inject(RUNTIME_CONFIG);

  if (
    config.systemDataBackend === "local" &&
    (await deviceSessions.canOpenCachedPages())
  )
    return true;

  try {
    if (await auth.getVerifiedUser()) return true;
  } catch {
    // Fail closed when Auth cannot confirm the persisted session.
  }
  try {
    if (await deviceSessions.getAccessToken()) return true;
  } catch {
    // Keep an existing paired route during a temporary offline token refresh.
    // Expired/revoked sessions clear paired() inside DeviceSessionService, and
    // System still enforces the token on every business request.
    if (deviceSessions.paired()) return true;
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
  if (await deviceSessions.canOpenCachedPages()) return true;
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
  const config = inject(RUNTIME_CONFIG);
  if (
    config.systemDataBackend === "local" &&
    (await deviceSessions.canOpenCachedPages())
  )
    return router.createUrlTree(["/home"]);
  try {
    if (await auth.getVerifiedUser()) return router.createUrlTree(["/home"]);
  } catch {
    // Public Auth routes stay available while the Auth service is offline.
  }
  try {
    if (await deviceSessions.getAccessToken())
      return router.createUrlTree(["/home"]);
  } catch {
    // A locally paired client can return to the app shell while offline.
    // Invalid/expired sessions clear paired() before this fallback is checked.
    if (deviceSessions.paired()) return router.createUrlTree(["/home"]);
  }
  return true;
};
