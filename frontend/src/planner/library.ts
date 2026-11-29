/** The user's saved production lines (backend: /api/lines). */
import { api } from '@/api'
import type { PlanConfig } from './plan'

export interface LineSummary {
  id: string
  name: string
  item: string
  updatedAt: string
}

export interface LineDetail extends LineSummary {
  config: PlanConfig
  createdAt: string
}

export const listLines = () => api<LineSummary[]>('/lines')
export const getLine = (id: string) => api<LineDetail>(`/lines/${id}`)
export const createLine = (name: string, config: PlanConfig) =>
  api<LineDetail>('/lines', { method: 'POST', body: JSON.stringify({ name, config }) })
export const updateLine = (id: string, name: string, config: PlanConfig) =>
  api<LineDetail>(`/lines/${id}`, { method: 'PUT', body: JSON.stringify({ name, config }) })
export const deleteLine = (id: string) => api<void>(`/lines/${id}`, { method: 'DELETE' })
