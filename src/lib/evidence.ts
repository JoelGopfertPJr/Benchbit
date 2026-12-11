import { supabase } from './supabase'
import type { Evidence } from './types'

export async function uploadEvidence(orgId: string, runId: string, runStepId: string, file: File) {
  const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80) || 'evidencia.png'
  const path = `${orgId}/${runId}/${runStepId}-${Date.now()}-${safe}`
  const up = await supabase.storage.from('evidence').upload(path, file, { contentType: file.type || 'image/png' })
  if (up.error) return up.error.message
  const kind = file.type.startsWith('video/') ? 'video' : file.type.startsWith('image/') ? 'screenshot' : 'file'
  const { error } = await supabase.from('evidence').insert({ org_id: orgId, run_step_id: runStepId, storage_path: path, file_name: file.name, kind })
  return error?.message ?? null
}

export async function signedUrls(items: Evidence[]) {
  if (!items.length) return {} as Record<string, string>
  const { data } = await supabase.storage.from('evidence').createSignedUrls(items.map((e) => e.storage_path), 3600)
  const out: Record<string, string> = {}
  data?.forEach((d, i) => { if (d.signedUrl) out[items[i].id] = d.signedUrl })
  return out
}
