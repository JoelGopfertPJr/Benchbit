// Ponte entre a aplicação e a extensão "BenchBit Recorder" (Chrome)
export const RECORDER_EXTENSION_ID = 'bghpogolifncknmgjjgedeiadogbeikf'

export type AutomationKind = 'goto' | 'click' | 'fill' | 'select' | 'check' | 'press' | 'assertText'

export interface Automation {
  kind: AutomationKind
  selector?: string
  value?: string
  label?: string
  display?: string
  checked?: boolean
  secret?: boolean
  url?: string
}

export interface RecordedStep extends Automation {
  screenshot?: string | null
}

export interface ReplayResult {
  ok: boolean
  error?: string
  before?: string | null
  after?: string | null
}

type ChromeRuntime = { sendMessage: (id: string, msg: unknown, cb: (r: unknown) => void) => void; lastError?: { message?: string } }
const runtime = (): ChromeRuntime | undefined => (window as unknown as { chrome?: { runtime?: ChromeRuntime } }).chrome?.runtime

function send<T>(msg: unknown, timeout = 0): Promise<T> {
  return new Promise((resolve, reject) => {
    const rt = runtime()
    if (!rt?.sendMessage) return reject(new Error('no-extension'))
    let timer: ReturnType<typeof setTimeout> | undefined
    if (timeout) timer = setTimeout(() => reject(new Error('timeout')), timeout)
    try {
      rt.sendMessage(RECORDER_EXTENSION_ID, msg, (r) => {
        if (timer) clearTimeout(timer)
        if (rt.lastError || !r) return reject(new Error(rt.lastError?.message ?? 'no-extension'))
        resolve(r as T)
      })
    } catch (e) {
      reject(e)
    }
  })
}

export async function detectRecorder(): Promise<string | null> {
  try {
    const r = await send<{ ok: boolean; version: string }>({ type: 'ping' }, 1500)
    return r.ok ? r.version : null
  } catch {
    return null
  }
}

export const startRecording = (url: string, testId: string) => send<{ ok: boolean; error?: string }>({ type: 'startRecording', url, testId })
export const recordingStatus = () => send<{ ok: boolean; recording: boolean; testId: string | null; count: number; stopped: boolean }>({ type: 'recordingStatus' }, 2000)
export const stopRecording = () => send<{ ok: boolean; steps: RecordedStep[] }>({ type: 'stopRecording' })
export const replay = (url: string | null, steps: Automation[]) =>
  send<{ ok: boolean; results: ReplayResult[]; error?: string }>({ type: 'replay', url, steps })

/** Texto do step (ação + resultado esperado) a partir da ação gravada */
export function describe(a: Automation, lang: string): { action: string; expected: string } {
  const pt = lang.startsWith('pt')
  const lbl = a.label ? `"${a.label}"` : a.selector ?? ''
  switch (a.kind) {
    case 'goto':
      return { action: pt ? `Abrir ${a.value}` : `Open ${a.value}`, expected: pt ? 'A página abre sem erros' : 'The page opens without errors' }
    case 'click':
      return { action: pt ? `Clicar em ${lbl}` : `Click ${lbl}`, expected: pt ? 'A aplicação responde à ação' : 'The application responds' }
    case 'fill':
      return {
        action: pt ? `Preencher ${lbl} com "${a.secret ? '••••' : a.value}"` : `Fill ${lbl} with "${a.secret ? '••••' : a.value}"`,
        expected: pt ? 'O campo aceita o valor' : 'The field accepts the value',
      }
    case 'select':
      return { action: pt ? `Selecionar "${a.display ?? a.value}" em ${lbl}` : `Select "${a.display ?? a.value}" in ${lbl}`, expected: pt ? 'A opção fica selecionada' : 'The option is selected' }
    case 'check':
      return { action: pt ? `${a.checked ? 'Marcar' : 'Desmarcar'} ${lbl}` : `${a.checked ? 'Check' : 'Uncheck'} ${lbl}`, expected: '' }
    case 'press':
      return { action: pt ? `Premir ${a.value ?? 'Enter'} em ${lbl}` : `Press ${a.value ?? 'Enter'} in ${lbl}`, expected: '' }
    case 'assertText':
      return { action: pt ? `Verificar o texto em ${lbl}` : `Check text in ${lbl}`, expected: pt ? `Mostra "${a.value}"` : `Shows "${a.value}"` }
  }
}

export function dataUrlToFile(dataUrl: string, name: string): File {
  const [head, b64] = dataUrl.split(',')
  const mime = /data:([^;]+)/.exec(head)?.[1] ?? 'image/jpeg'
  const bin = atob(b64)
  const arr = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i)
  return new File([arr], name, { type: mime })
}

// ---------- Execução por IA (extensão v1.1+) ----------
export const AI_MIN_VERSION = '1.1.0'
export const supportsAi = (version: string | null) => {
  if (!version) return false
  const [a, b] = version.split('.').map(Number)
  return a > 1 || (a === 1 && b >= 1)
}

export interface PageElement {
  ref: number
  tag: string
  selector: string
  role?: string
  type?: string
  label?: string
  text?: string
  placeholder?: string
  value?: string
  checked?: boolean
  disabled?: boolean
  options?: string[]
  href?: string
}
export interface PageSnapshot { url: string; title: string; text: string; elements: PageElement[]; screenshot: string | null }

/** Liga ao separador da aplicação em teste (usa o que já está aberto; restart = volta ao URL inicial). */
export const openSession = (url: string, restart = false) => send<{ ok: boolean; reused: boolean; url: string; error?: string }>({ type: 'session:open', url, restart })
export const pageSnapshot = async () => {
  const r = await send<{ ok: boolean; error?: string } & PageSnapshot>({ type: 'session:snapshot' })
  if (!r.ok) throw new Error(r.error ?? 'snapshot')
  return r as PageSnapshot
}
export const pageAct = async (step: Omit<Automation, 'kind'> & { kind: AutomationKind | 'wait' }) => {
  const r = await send<{ ok: boolean; result?: { ok: boolean; error?: string }; error?: string }>({ type: 'session:act', step })
  return r.result ?? { ok: false, error: r.error ?? 'sem resposta da extensão' }
}
export const closeSession = () => send<{ ok: boolean }>({ type: 'session:close' }).catch(() => undefined)
