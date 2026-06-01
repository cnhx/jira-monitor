import { safeStorage } from "electron";
import Store from "electron-store";

const store = new Store<{ tokenCipher?: string }>({ name: "secrets" });

export function saveToken(plain: string): void {
  if (!safeStorage.isEncryptionAvailable()) throw new Error("系统加密不可用，无法安全存储 token");
  store.set("tokenCipher", safeStorage.encryptString(plain).toString("base64"));
}

export function loadToken(): string | null {
  const c = store.get("tokenCipher");
  if (!c) return null;
  return safeStorage.decryptString(Buffer.from(c, "base64"));
}

export function clearToken(): void {
  store.delete("tokenCipher");
}
