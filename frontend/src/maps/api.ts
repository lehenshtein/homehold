import { apiFetch } from '../api';
import type { MapData } from './model';

export interface MapSummary {
  id: string;
  name: string;
  updatedAt: string;
}

export interface IsoMapRecord extends MapSummary {
  data: MapData;
}

const json = (body: unknown): RequestInit => ({ body: JSON.stringify(body) });

export const mapsApi = {
  list: () => apiFetch<MapSummary[]>('/isomap'),
  get: (id: string) => apiFetch<IsoMapRecord>(`/isomap/${id}`),
  create: (name: string, data: MapData) => apiFetch<IsoMapRecord>('/isomap', { method: 'POST', ...json({ name, data }) }),
  update: (id: string, patch: { name?: string; data?: MapData }) => apiFetch<IsoMapRecord>(`/isomap/${id}`, { method: 'PUT', ...json(patch) }),
  duplicate: (id: string) => apiFetch<IsoMapRecord>(`/isomap/${id}/duplicate`, { method: 'POST' }),
  remove: (id: string) => apiFetch<unknown>(`/isomap/${id}`, { method: 'DELETE' }),
};
