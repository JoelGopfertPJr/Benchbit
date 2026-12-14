import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../../context/AuthContext'
import { useMembers } from '../../context/MembersContext'
import { useOrg } from '../../context/OrgContext'
import { useTree } from '../../context/TreeContext'
import type { ReportCtx } from './build'
import type { ReportDoc } from './model'

/** Contexto comum e estado de geração (progresso/erro) dos documentos */
export function useReport() {
  const { t, i18n } = useTranslation()
  const { session } = useAuth()
  const { org } = useOrg()
  const { members } = useMembers()
  const { projects, cycles, scenarios } = useTree()
  const [progress, setProgress] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const run = async (make: (ctx: ReportCtx) => Promise<ReportDoc>, format: 'docx' | 'pdf') => {
    if (!org || !session) return
    setError(null)
    setProgress(t('report.generating'))
    try {
      const ctx: ReportCtx = {
        t, lang: i18n.resolvedLanguage ?? 'pt', org, members, me: session.user.id, projects, cycles, scenarios,
        onProgress: setProgress,
      }
      const doc = await make(ctx)
      setProgress(t('report.generating'))
      const { exportDoc } = await import('./build')
      await exportDoc(doc, format)
      setProgress(null)
    } catch (e) {
      setProgress(null)
      setError(String((e as Error).message ?? e))
    }
  }
  return { run, progress, error }
}
