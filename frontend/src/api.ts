import { getToken } from './auth';

const API_URL = import.meta.env.VITE_API_URL || '';

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options?.headers as Record<string, string>),
  };
  if (token) {
    headers['Authorization'] = token;
  }
  const res = await fetch(`${API_URL}${path}`, { ...options, headers });
  if (res.status === 401) {
    // Token expired or invalid — force re-login
    sessionStorage.clear();
    window.location.href = '/';
    throw new Error('Session expired');
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error_message || `Request failed: ${res.status}`);
  }
  return res.json();
}

export interface Snapshot {
  snapshot_id: string;
  cluster_id: string;
  creation_time: string;
  status: string;
  snapshot_type: string;
  owner_account: string;
  size_in_mb: number;
  tags: Record<string, string>;
}

export interface TableInfo {
  database_name: string;
  schema_name: string;
  table_name: string;
}

export interface RestoreJob {
  job_id: string;
  snapshot_id: string;
  source_database: string;
  source_schema: string;
  source_table: string;
  target_cluster_id: string;
  target_database: string;
  target_schema: string;
  target_table: string;
  status: string;
  error_message: string | null;
  created_at: string;
  updated_at: string;
  request_id: string;
  requested_by: string;
}

interface PaginatedResponse<T> { items: T[]; next_token: string | null }

export const api = {
  getSnapshots: (params?: Record<string, string>) => {
    const qs = params ? '?' + new URLSearchParams(params).toString() : '';
    return request<PaginatedResponse<Snapshot>>(`/snapshots${qs}`);
  },
  getTables: (snapshotId: string, params?: Record<string, string>) => {
    const qs = params ? '?' + new URLSearchParams(params).toString() : '';
    return request<PaginatedResponse<TableInfo>>(`/snapshots/${snapshotId}/tables${qs}`);
  },
  createRestoreJob: (body: Record<string, string>) =>
    request<{ job_id: string; status: string }>('/restore-jobs', {
      method: 'POST', body: JSON.stringify(body),
    }),
  getRestoreJobs: () => request<PaginatedResponse<RestoreJob>>('/restore-jobs'),
  getRestoreJob: (jobId: string) => request<RestoreJob>(`/restore-jobs/${jobId}`),
};
