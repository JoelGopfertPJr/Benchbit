// Ícones da árvore lateral (RF-EST-06): traço simples, 14 px, cor por nível
const base = { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true }

/** Projeto: pasta */
export const ProjectIcon = () => (
  <svg {...base} className="ti ti-project"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
)
/** Ciclo: setas em círculo */
export const CycleIcon = () => (
  <svg {...base} className="ti ti-cycle"><path d="M20 11a8 8 0 0 0-14.6-4.5M4 4v3h3M4 13a8 8 0 0 0 14.6 4.5M20 20v-3h-3" /></svg>
)
/** Cenário: fluxo de processo */
export const ScenarioIcon = () => (
  <svg {...base} className="ti ti-scenario"><rect x="3" y="4" width="6" height="5" rx="1" /><rect x="15" y="15" width="6" height="5" rx="1" /><path d="M6 9v4a2 2 0 0 0 2 2h7" /></svg>
)
/** Teste: lista com visto */
export const TestIcon = () => (
  <svg {...base} className="ti ti-test"><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M9 3v2h6V3M9 12l2 2 4-4" /></svg>
)
