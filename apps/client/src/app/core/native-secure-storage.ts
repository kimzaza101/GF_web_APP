import { Capacitor } from "@capacitor/core";
import { SecureStorage } from "@aparajita/capacitor-secure-storage";
import { Preferences } from "@capacitor/preferences";
import type { SupportedStorage } from "@supabase/supabase-js";

const STORAGE_PREFIX = "gf-secretary-v1";
let initialization: Promise<void> | null = null;

export const isNativePlatform = Capacitor.isNativePlatform();

export function initializeNativeSecureStorage(): Promise<void> {
  if (!isNativePlatform) return Promise.resolve();
  initialization ??= (async () => {
    await SecureStorage.setSynchronize(false);
    await SecureStorage.setKeyPrefix(STORAGE_PREFIX);
  })();
  return initialization;
}

export async function getSecureItem(key: string): Promise<string | null> {
  await initializeNativeSecureStorage();
  return SecureStorage.getItem(key);
}

export async function setSecureItem(key: string, value: string): Promise<void> {
  await initializeNativeSecureStorage();
  await SecureStorage.setItem(key, value);
}

export async function removeSecureItem(key: string): Promise<void> {
  await initializeNativeSecureStorage();
  await SecureStorage.remove(key, false);
}

/** Native migration path: move an existing Supabase token into OS secure storage. */
export const nativeAuthStorage: SupportedStorage = {
  async getItem(key) {
    await initializeNativeSecureStorage();
    const secureValue = await SecureStorage.getItem(key);
    if (secureValue !== null) return secureValue;
    const legacyValue = (await Preferences.get({ key })).value;
    if (legacyValue !== null) {
      await SecureStorage.setItem(key, legacyValue);
      await Preferences.remove({ key });
    }
    return legacyValue;
  },
  async setItem(key, value) {
    await setSecureItem(key, value);
    await Preferences.remove({ key });
  },
  async removeItem(key) {
    await removeSecureItem(key);
    await Preferences.remove({ key });
  },
};
