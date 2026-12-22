let inMemoryDeviceId: string | null = null;
const DEVICE_ID_STORAGE_KEY = 'crust-device-fp-v1';

/**
 * Generates or retrieves a stable per-browser-session device identifier used
 * solely for abuse rate-limiting and automated sign-up detection headers.
 * Not used for authentication.
 */
export function getOrCreateDeviceId(): string {
  if (inMemoryDeviceId) return inMemoryDeviceId;
  try {
    const existing = window.sessionStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{12,64}$/.test(existing)) {
      inMemoryDeviceId = existing;
      return existing;
    }
    const bytes = new Uint8Array(12);
    window.crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    const created = `dev_${hex}`;
    window.sessionStorage.setItem(DEVICE_ID_STORAGE_KEY, created);
    inMemoryDeviceId = created;
    return created;
  } catch {
    const fallback = `dev_${Math.random().toString(36).slice(2, 14)}${Date.now().toString(36)}`;
    inMemoryDeviceId = fallback;
    return fallback;
  }
}
