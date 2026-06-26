import Constants from "expo-constants";

const BASE =
  process.env.EXPO_PUBLIC_BACKEND_URL ||
  (Constants.expoConfig?.extra as any)?.backendUrl ||
  "";

export const API = `${BASE}/api`;

async function request<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
    ...opts,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`${res.status}: ${text || res.statusText}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  get: <T>(p: string) => request<T>(p),
  post: <T>(p: string, body?: any) =>
    request<T>(p, { method: "POST", body: body ? JSON.stringify(body) : undefined }),
  put: <T>(p: string, body?: any) =>
    request<T>(p, { method: "PUT", body: body ? JSON.stringify(body) : undefined }),
  del: <T>(p: string) => request<T>(p, { method: "DELETE" }),
};

// ---------- Types ----------
export type SyncStatus = "remote_only" | "local_only" | "synced" | "syncing";
export type MediaLocation = "phone" | "pi" | "both";

export interface MediaItem {
  id: string;
  filename: string;
  folder: string;
  type: "photo" | "video";
  size_bytes: number;
  width: number;
  height: number;
  duration_sec?: number | null;
  thumb_b64: string;
  full_b64?: string | null;
  sync_status: SyncStatus;
  location: MediaLocation;
  created_at: string;
  modified_at: string;
}

export interface MediaList {
  items: MediaItem[];
  total: number;
}

export interface TransferItem {
  id: string;
  media_id: string;
  filename: string;
  thumb_b64: string;
  direction: "upload" | "download";
  size_bytes: number;
  progress: number;
  speed_mbps: number;
  status: "queued" | "active" | "paused" | "done" | "failed";
  created_at: string;
}

export interface SyncStats {
  synced: number;
  pending: number;
  failed: number;
  active: number;
  total: number;
}

export interface StorageInfo {
  phone_used_gb: number;
  phone_total_gb: number;
  pi_used_gb: number;
  pi_total_gb: number;
}

export interface PiServer {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  auth_method: "password" | "token";
  connected: boolean;
  last_connected?: string;
  created_at: string;
}

export interface Folder {
  name: string;
  item_count: number;
  cover_thumb_b64?: string;
}

export interface Device {
  id: string;
  name: string;
  owner: string;
  last_seen: string;
  items_synced: number;
  is_current?: boolean;
}

export interface Settings {
  wifi_only: boolean;
  auto_sync: boolean;
  background_sync: boolean;
  delete_after_upload: boolean;
  selected_folders: string[];
}
