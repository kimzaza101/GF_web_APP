import { Injectable } from "@angular/core";
import type { DeviceSession } from "@secretary/contracts";

import { DeviceReadCache } from "./device-read-cache";
import {
  getSecureItem,
  isNativePlatform,
  removeSecureItem,
  setSecureItem,
} from "./native-secure-storage";

const CACHE_KEY = "rev4-device-read-cache-v1";

@Injectable({ providedIn: "root" })
export class DeviceReadCacheService extends DeviceReadCache {
  constructor() {
    super(
      isNativePlatform
        ? {
            get: () => getSecureItem(CACHE_KEY),
            set: (value) => setSecureItem(CACHE_KEY, value),
            remove: () => removeSecureItem(CACHE_KEY),
          }
        : null,
    );
  }

  setSession(session: DeviceSession | null): Promise<void> {
    return this.setScope(
      session
        ? `${session.ownerId}:${session.userId}:${session.deviceId}:${session.sessionId}`
        : null,
      session ? Date.parse(session.refreshExpiresAt) : 0,
    );
  }
}
