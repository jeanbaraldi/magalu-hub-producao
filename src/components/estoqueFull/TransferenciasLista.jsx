import { ArrowRight } from 'lucide-react'
import { dataHora } from '../magalu/formatos'

export default function TransferenciasLista({ transferencias, titulos, limite = 8 }) {
  if (transferencias.length === 0) return null
  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-4">
      <h3 className="text-sm font-bold text-slate-900">Transferências entre CDs</h3>
      <p className="text-xs text-slate-500 mb-3">Detectadas na leitura diária: um CD perdeu e outro ganhou o mesmo SKU, descontadas vendas e abastecimentos.</p>
      <ul className="divide-y divide-slate-100">
        {transferencias.slice(0, limite).map((t, i) => (
          <li key={i} className="py-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className="text-xs text-slate-500 w-24 tabular-nums">{dataHora(t.quando)}</span>
            <span className="flex-1 min-w-[160px] truncate"><span className="font-mono text-xs text-slate-400 mr-1">{t.sku}</span>{titulos.get(t.sku) ?? ''}</span>
            <span className="inline-flex items-center gap-1 text-xs text-slate-700">
              {t.origem.join(', ')} <ArrowRight aria-hidden="true" size={12} /> {t.destino.join(', ')}
            </span>
            <span className="font-semibold tabular-nums">{t.quantidade} un.</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
