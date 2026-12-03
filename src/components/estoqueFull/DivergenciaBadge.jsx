import StatusBadge from '../magalu/StatusBadge'

/** Divergência = informado − esperado. null = não calculável (nunca "0"). */
export default function DivergenciaBadge({ valor }) {
  if (valor == null) return <span className="text-slate-400">—</span>
  if (valor === 0) return <StatusBadge label="Confere" tone="emerald" />
  return <StatusBadge label={`${valor > 0 ? '+' : '−'}${Math.abs(valor)} un.`} tone={valor > 0 ? 'amber' : 'rose'} />
}
