import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import {
  dataUrlToFile, describe, detectRecorder, recordingStatus, replay, startRecording, stopRecording,
  type Automation, type AutomationKind, type ReplayResult,
} from '../lib/recorder'
import { supabase } from '../lib/supabase'
import type { Test } from '../lib/types'
import type { Draft } from '../pages/TestEditorPage'

const KINDS: AutomationKind[] = ['goto', 'click', 'fill', 'select', 'check', 'press', 'assertText']
const HAS_VALUE: AutomationKind[] = ['goto', 'fill', 'select', 'press', 'assertText']

/** Campos editáveis do script de um step (tipo de ação, seletor, valor) */
export function ScriptFields({ automation, editable, onChange }: { automation: Automation; editable: boolean; onChange: (a: Automation | null) => void }) {
  const { t } = useTranslation()
  const a = automation
  if (!editable) {
    return <code className="script">{a.kind}{a.selector ? ` ${a.selector}` : ''}{a.value ? ` = ${a.secret ? '••••' : a.value}` : ''}</code>
  }
  return (
    <div className="script-fields">
      <select value={a.kind} onChange={(e) => onChange({ ...a, kind: e.target.value as AutomationKind })} aria-label={t('recorder.kind')}>
        {KINDS.map((k) => <option key={k} value={k}>{t(`recorder.kinds.${k}`)}</option>)}
      </select>
      {a.kind !== 'goto' && (
        <input value={a.selector ?? ''} placeholder={t('recorder.selector')} aria-label={t('recorder.selector')} onChange={(e) => onChange({ ...a, selector: e.target.value })} />
      )}
      {HAS_VALUE.includes(a.kind) && (
        <input value={a.value ?? ''} placeholder={a.secret ? t('recorder.secretPh') : t('recorder.value')} aria-label={t('recorder.value')}
          type={a.secret ? 'password' : 'text'} onChange={(e) => onChange({ ...a, value: e.target.value })} />
      )}
      <button type="button" className="icon-btn dark" title={t('recorder.removeScript')} onClick={() => onChange(null)}>✕</button>
    </div>
  )
}

/** Visualizador da gravação: percorre os steps com a captura feita no momento da gravação */
export function RecordingViewer({ index, steps, shots, onMove, onClose }: {
  index: number
  steps: Draft[]
  shots: Record<string, string>
  onMove: (i: number) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const s = steps[index]
  const url = s.screenshot_path ? shots[s.screenshot_path] : undefined
  const go = (d: number) => {
    let i = index + d
    while (i >= 0 && i < steps.length && !(steps[i].screenshot_path && shots[steps[i].screenshot_path!])) i += d
    if (i >= 0 && i < steps.length) onMove(i)
  }
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') go(1)
      else if (e.key === 'ArrowLeft') go(-1)
      else if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  })
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="viewer" role="dialog" aria-modal="true" aria-label={t('recorder.viewRecording')} onMouseDown={(e) => e.stopPropagation()}>
        <div className="viewer-head">
          <strong>{t('recorder.stepN', { n: index + 1, total: steps.length })}</strong>
          <span>{s.action}</span>
          <button type="button" className="icon-btn dark" onClick={onClose} aria-label={t('common.close')}>✕</button>
        </div>
        {url ? <img src={url} alt="" /> : <div className="placeholder">{t('recorder.noShot')}</div>}
        <div className="viewer-foot">
          <button type="button" className="btn ghost small" onClick={() => go(-1)}>← {t('recorder.prev')}</button>
          {s.expected_result && <span className="muted small">{t('library.expected')}: {s.expected_result}</span>}
          <button type="button" className="btn ghost small" onClick={() => go(1)}>{t('recorder.next')} →</button>
        </div>
      </div>
    </div>
  )
}

export function RecorderPanel({ test, steps, editable, dirty, onImport }: {
  test: Test
  steps: Draft[]
  editable: boolean
  dirty: boolean
  onImport: (d: Draft[]) => void
}) {
  const { t, i18n } = useTranslation()
  const [version, setVersion] = useState<string | null | undefined>(undefined)
  const [recording, setRecording] = useState(false)
  const [count, setCount] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [results, setResults] = useState<ReplayResult[] | null>(null)
  const [zoom, setZoom] = useState<string | null>(null)
  const stopping = useRef(false)
  const scripted = steps.filter((s) => s.automation)

  // Ao abrir o editor, retoma uma gravação deste teste que ainda esteja na extensão (ex.: página recarregada)
  useEffect(() => {
    void detectRecorder().then(async (v) => {
      setVersion(v)
      if (!v) return
      try {
        const s = await recordingStatus()
        if (s.recording && s.testId === test.id) {
          setCount(s.count)
          setRecording(true)
        }
      } catch { /* sem gravação */ }
    })
  }, [test.id])

  const finish = async () => {
    if (stopping.current) return
    stopping.current = true
    setBusy(true)
    try {
      const r = await stopRecording()
      const drafts: Draft[] = []
      const stamp = Date.now()
      for (const [i, s] of r.steps.entries()) {
        const { screenshot, ...automation } = s
        let screenshot_path: string | null = null
        if (screenshot) {
          const path = `${test.org_id}/recordings/${test.id}/${stamp}-${i + 1}.jpg`
          const up = await supabase.storage.from('evidence').upload(path, dataUrlToFile(screenshot, `${i + 1}.jpg`), { contentType: 'image/jpeg' })
          if (!up.error) screenshot_path = path
        }
        const d = describe(automation, i18n.resolvedLanguage ?? 'pt')
        drafts.push({ action: d.action, expected_result: d.expected, assigned_to: null, automation, screenshot_path })
      }
      // Ao acrescentar a um teste já com passos, não repete a abertura da página
      onImport(steps.length && drafts[0]?.automation?.kind === 'goto' ? drafts.slice(1) : drafts)
    } catch (e) {
      setError(String((e as Error).message))
    } finally {
      setRecording(false)
      setBusy(false)
      stopping.current = false
    }
  }

  useEffect(() => {
    if (!recording) return
    const id = setInterval(async () => {
      try {
        const s = await recordingStatus()
        setCount(s.count)
        if (s.stopped) void finish()
      } catch { /* extensão ocupada */ }
    }, 1500)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recording])

  const start = async () => {
    setError(null)
    if (!test.app_url) return setError(t('recorder.needUrl'))
    try {
      const r = await startRecording(test.app_url, test.id)
      if (!r.ok) return setError(r.error ?? 'erro')
      setCount(1)
      setRecording(true)
    } catch (e) {
      setError(String((e as Error).message))
    }
  }

  const play = async () => {
    setError(null)
    setResults(null)
    setBusy(true)
    try {
      const auto = scripted.map((s) => s.automation as Automation)
      const startUrl = auto[0]?.kind === 'goto' ? null : test.app_url
      const r = await replay(startUrl, auto)
      setResults(r.results)
    } catch (e) {
      setError(String((e as Error).message))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="panel recorder">
      <div className="section-head">
        <h2>{t('recorder.title')}</h2>
        <span className="small muted">
          {version === undefined ? t('common.loading') : version ? t('recorder.installed', { version }) : <>{t('recorder.notInstalled')} <Link to="/admin">{t('recorder.install')}</Link></>}
        </span>
      </div>
      <p className="muted small">{t('recorder.help')}</p>
      <div className="title-actions">
        {editable && !recording && (
          <button type="button" className="btn ghost small" disabled={!version || busy} onClick={start}>● {t('recorder.record')}</button>
        )}
        {recording && (
          <>
            <span className="rec-dot" /> <span className="small">{t('recorder.recording', { count })}</span>
            <button type="button" className="btn primary small" disabled={busy} onClick={finish}>■ {t('recorder.stopImport')}</button>
          </>
        )}
        {!recording && (
          <button type="button" className="btn primary small" disabled={!version || busy || scripted.length === 0} onClick={play}>▶ {t('recorder.play')}</button>
        )}
        {busy && <span className="small muted">{t('recorder.working')}</span>}
        {dirty && scripted.length > 0 && !recording && <span className="small muted">{t('recorder.unsaved')}</span>}
      </div>
      {error && <p className="error small">{error === 'no-extension' ? t('recorder.notInstalled') : error}</p>}

      {results && (
        <ol className="replay-results">
          {results.map((r, i) => {
            const st = scripted[i]
            return (
              <li key={i} className={r.ok ? 'ok' : 'bad'}>
                <div><strong>{r.ok ? '✓' : '✕'}</strong> {st?.action}</div>
                {r.error && <div className="error small">{r.error}</div>}
                <div className="evidence">
                  {r.before && <button type="button" className="thumb" title={t('recorder.before')} onClick={() => setZoom(r.before!)}><img src={r.before} alt={t('recorder.before')} /></button>}
                  {r.after && <button type="button" className="thumb" title={t('recorder.after')} onClick={() => setZoom(r.after!)}><img src={r.after} alt={t('recorder.after')} /></button>}
                </div>
              </li>
            )
          })}
          {results.length < scripted.length && <li className="muted small">{t('recorder.stoppedAt', { n: results.length })}</li>}
        </ol>
      )}
      {zoom && <div className="modal-backdrop" onClick={() => setZoom(null)}><img className="preview" src={zoom} alt="" /></div>}
    </section>
  )
}
