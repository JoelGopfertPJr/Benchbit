import { supabase } from './supabase'

export type AaasStatus = 'clarifying' | 'ready' | 'in_progress' | 'done' | 'cancelled'
export type AaasAction = 'questions' | 'consolidate' | 'design_tests' | 'test_data' | 'document'
export type AaasAgent = 'analyst' | 'designer' | 'data' | 'executor' | 'documenter'

export const AAAS_STATUSES: AaasStatus[] = ['clarifying', 'ready', 'in_progress', 'done', 'cancelled']
export const AAAS_TEST_TYPES = ['functional', 'integration', 'regression', 'uat', 'e2e', 'performance', 'security', 'migration'] as const
export const AAAS_TOPICS = ['scope', 'objective', 'system', 'data', 'environment', 'risk', 'other'] as const
export const AAAS_KINDS = ['scope', 'objective', 'system', 'process', 'data', 'rule', 'environment', 'risk', 'glossary', 'other'] as const

export interface AaasRequest {
  id: string
  org_id: string
  number: number
  project_id: string | null
  title: string
  request: string
  objective: string | null
  system_name: string | null
  system_url: string | null
  test_types: string[]
  due_date: string | null
  status: AaasStatus
  scope_summary: string | null
  assigned_to: string | null
  requested_by: string | null
  client: string | null
  responders: string[]
  cycle_id: string | null
  created_at: string
}

/** Quem pode responder às perguntas: gestores, testadores e os respondentes escolhidos no pedido (mesmo com perfil Leitor). */
export const canAnswer = (req: Pick<AaasRequest, 'assigned_to' | 'responders'>, role: string | null | undefined, me: string | undefined) =>
  role === 'org_admin' || role === 'test_manager' || role === 'tester' || (!!me && (req.assigned_to === me || req.responders.includes(me)))

export interface AaasQuestion {
  id: string
  request_id: string
  round: number
  position: number
  topic: string
  question: string
  rationale: string | null
  answer: string | null
  status: 'open' | 'answered' | 'skipped'
  answered_by: string | null
  answered_at: string | null
  published_at: string | null
  created_at: string
}

export interface AaasAttachment {
  id: string
  request_id: string
  question_id: string | null
  storage_path: string
  file_name: string
  mime_type: string | null
  size_bytes: number | null
  extracted_text: string | null
  created_by: string | null
  created_at: string
}

export interface AaasKnowledge {
  id: string
  request_id: string
  kind: string
  title: string
  content: string
  source: 'agent' | 'answer' | 'attachment' | 'manual'
  shared: boolean
  created_by: string | null
  updated_at: string
}

export interface AaasRun {
  id: string
  agent: AaasAgent
  action: AaasAction | 'execute'
  status: 'running' | 'done' | 'error'
  instructions: string | null
  summary: string | null
  error: string | null
  model: string | null
  input_tokens: number | null
  output_tokens: number | null
  created_by: string | null
  created_at: string
  finished_at: string | null
}

export interface ProposedStep { action: string; expected_result: string }
export interface TestCasePayload {
  name: string
  description: string
  priority: 'high' | 'medium' | 'low'
  technique: string
  preconditions: string
  test_data: string
  steps: ProposedStep[]
}
export interface DatasetPayload {
  name: string
  purpose: string
  linked_tests: string[]
  columns: string[]
  rows: string[][]
}
export interface AaasProposal<P = TestCasePayload | DatasetPayload> {
  id: string
  request_id: string
  run_id: string | null
  kind: 'test_case' | 'test_data'
  title: string
  payload: P
  status: 'proposed' | 'approved' | 'rejected'
  applied_test_id: string | null
  decided_by: string | null
  decided_at: string | null
  created_at: string
}

export type Recommendation = 'go' | 'go_with_risks' | 'no_go' | 'not_enough_data'
export interface ReportContent {
  executive_summary: string
  sections: { title: string; body: string }[]
  risks: string[]
  recommendation: Recommendation
  recommendation_text: string
  next_steps: string[]
}
export interface AaasReport {
  id: string
  request_id: string
  run_id: string | null
  content: ReportContent
  created_by: string | null
  created_at: string
}

/** Uma tarefa "running" há mais de 6 minutos foi interrompida (limite de tempo da Edge Function). */
export const isStale = (r: AaasRun) => r.status === 'running' && Date.now() - new Date(r.created_at).getTime() > 6 * 60 * 1000

export async function callAgent(requestId: string, action: AaasAction, lang: string, instructions?: string) {
  const { data, error } = await supabase.functions.invoke('aaas-agent', {
    body: { request_id: requestId, action, lang, instructions: instructions?.trim() || undefined },
  })
  if (error) {
    // A função devolve { error } com o motivo; tenta lê-lo
    const ctx = (error as { context?: Response }).context
    try {
      const body = ctx ? await ctx.json() : null
      if (body?.error) return body.error as string
    } catch { /* sem corpo */ }
    return error.message
  }
  return (data as { error?: string })?.error ?? null
}

const TEXT_EXT = /\.(txt|csv|tsv|md|json|xml|html?|sql|log|ya?ml|feature)$/i

/** Extrai texto no browser dos formatos que o agente não lê diretamente (texto simples e Word). */
async function extractText(file: File): Promise<string | null> {
  try {
    if (file.type.startsWith('text/') || TEXT_EXT.test(file.name) || file.type === 'application/json') {
      return (await file.text()).slice(0, 200_000)
    }
    if (/\.docx$/i.test(file.name)) {
      const mammoth = await import('mammoth/mammoth.browser.js')
      const res = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })
      return res.value.slice(0, 200_000)
    }
  } catch (e) {
    console.error('extractText', e)
  }
  return null
}

export async function uploadAttachment(orgId: string, requestId: string, file: File, questionId?: string | null) {
  const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80) || 'anexo'
  const path = `${orgId}/${requestId}/${Date.now()}-${safe}`
  const up = await supabase.storage.from('aaas').upload(path, file, { contentType: file.type || 'application/octet-stream' })
  if (up.error) return up.error.message
  const extracted_text = await extractText(file)
  const { error } = await supabase.from('aaas_attachments').insert({
    org_id: orgId, request_id: requestId, question_id: questionId ?? null, storage_path: path,
    file_name: file.name, mime_type: file.type || null, size_bytes: file.size, extracted_text,
  })
  return error?.message ?? null
}

export async function openAttachment(a: AaasAttachment) {
  const { data } = await supabase.storage.from('aaas').createSignedUrl(a.storage_path, 600)
  if (data?.signedUrl) window.open(data.signedUrl, '_blank', 'noopener')
}

/** O agente lê texto, Word (.docx), PDF e imagens; os outros formatos ficam guardados mas não são lidos. */
export const agentCanRead = (a: Pick<AaasAttachment, 'extracted_text' | 'mime_type'>) =>
  !!a.extracted_text || a.mime_type === 'application/pdf' || /^image\/(png|jpeg|gif|webp)$/.test(a.mime_type ?? '')

export function datasetCsv(d: DatasetPayload) {
  const cell = (v: string) => (/[",;\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
  return [d.columns, ...d.rows].map((r) => r.map((v) => cell(String(v ?? ''))).join(';')).join('\r\n')
}

export function downloadText(name: string, text: string, type = 'text/csv;charset=utf-8') {
  const blob = new Blob(['﻿' + text], { type })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
