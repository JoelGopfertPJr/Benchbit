import { useTranslation } from 'react-i18next'
import { APP_VERSION } from '../lib/report/build'

interface Flow { lanes: string[]; steps: [string, string][]; notify: string; retest: string; results: string }

// Posições do fluxograma: coluna e raia de cada passo (1 a 7)
const W = 150, H = 64, LANE = 120, X0 = 150, GAP = 165, Y0 = 20
const POS: [number, number][] = [[0, 0], [1, 0], [2, 0], [3, 1], [4, 1], [4, 2], [5, 2]]
const bx = (i: number) => X0 + POS[i][0] * GAP
const by = (i: number) => Y0 + POS[i][1] * LANE + (LANE - H) / 2
const cyOf = (i: number) => by(i) + H / 2

/** RF-NAV-02: fluxograma do uso do BenchBit, com raias por perfil */
function HelpFlow({ f }: { f: Flow }) {
  const right = (i: number) => bx(i) + W
  const lanesH = Y0 + 3 * LANE
  return (
    <svg viewBox={`0 0 ${X0 + 6 * GAP + 20} ${lanesH + 12}`} role="img" aria-label={f.steps.map((s) => s[0]).join(', ')}>
      <defs>
        <marker id="help-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0L10 5L0 10z" fill="#5f6b7a" />
        </marker>
      </defs>
      {f.lanes.map((l, k) => (
        <g key={l}>
          <rect x="0" y={Y0 + k * LANE} width={X0 + 6 * GAP + 20} height={LANE} fill={k % 2 ? '#f5f7fa' : '#ffffff'} stroke="#e3e7ee" />
          <text x="14" y={Y0 + k * LANE + LANE / 2 + 4} fontSize="13" fontWeight="700" fill="#1f3a5f">{l}</text>
        </g>
      ))}
      <g fill="none" stroke="#5f6b7a" strokeWidth="1.4">
        <path d={`M${right(0)} ${cyOf(0)}H${bx(1)}`} markerEnd="url(#help-arrow)" />
        <path d={`M${right(1)} ${cyOf(1)}H${bx(2)}`} markerEnd="url(#help-arrow)" />
        <path d={`M${right(2)} ${cyOf(2)}H${bx(3) + W / 2}V${by(3)}`} markerEnd="url(#help-arrow)" />
        <path d={`M${right(3)} ${cyOf(3)}H${bx(4)}`} markerEnd="url(#help-arrow)" />
        <path d={`M${bx(4) + W / 2} ${by(4) + H}V${by(4) + H + 16}H${bx(3) + W / 2}V${by(3) + H}`} markerEnd="url(#help-arrow)" strokeDasharray="4 3" />
        <path d={`M${bx(3) + 30} ${by(3) + H}V${cyOf(5)}H${bx(5)}`} markerEnd="url(#help-arrow)" />
        <path d={`M${right(5)} ${cyOf(5)}H${bx(6)}`} markerEnd="url(#help-arrow)" />
      </g>
      <text x={bx(3) + W / 2 + 8} y={by(3) - 10} fontSize="11" fill="#5f6b7a">{f.notify}</text>
      <text x={bx(3) + W / 2 + 26} y={by(4) + H + 30} fontSize="11" fill="#5f6b7a">{f.retest}</text>
      <text x={bx(3) + 38} y={cyOf(5) - 6} fontSize="11" fill="#5f6b7a">{f.results}</text>
      {f.steps.map(([title, where], i) => (
        <g key={title}>
          <rect x={bx(i)} y={by(i)} width={W} height={H} rx="8" fill={i === 6 ? '#e3f6ef' : '#ffffff'} stroke={i === 6 ? '#1fa67a' : '#2b4c78'} strokeWidth={i === 6 ? 2 : 1.3} />
          <text x={bx(i) + W / 2} y={by(i) + 27} textAnchor="middle" fontSize="13" fontWeight="700" fill="#16202e">{title}</text>
          <text x={bx(i) + W / 2} y={by(i) + 46} textAnchor="middle" fontSize="11" fill="#5f6b7a">{where}</text>
        </g>
      ))}
    </svg>
  )
}

export function HelpPage() {
  const { t } = useTranslation()
  const sections = t('help.sections', { returnObjects: true }) as { title: string; text: string }[]
  const flow = t('help.flow', { returnObjects: true }) as Flow
  return (
    <div className="page wide">
      <div className="title-row"><h1>{t('help.title')}</h1><span className="badge">{t('help.version', { version: APP_VERSION })}</span></div>
      <section className="panel">
        <h2>{t('help.flowTitle')}</h2>
        <p className="muted small">{t('help.flowIntro')}</p>
        <div className="help-flow"><HelpFlow f={flow} /></div>
      </section>
      <h2>{t('help.guideTitle')}</h2>
      <ol className="help-list">
        {sections.map((s) => (
          <li key={s.title} className="panel"><h2>{s.title}</h2><p>{s.text}</p></li>
        ))}
      </ol>
    </div>
  )
}
