import { useState } from 'react'
import { Plus, Truck, Pencil } from 'lucide-react'
import Button from '../ui/Button'
import EmptyState from '../ui/EmptyState'
import StatusBadge from '../magalu/StatusBadge'
import { inteiro, dataHora } from '../magalu/formatos'

const dia = (d) => (d ? d.split('-').reverse().join('/') : '—')

/** Abastecimentos lançados, mais recentes primeiro. */
export default function EnviosLista({ envios, loading, onNovo, onEditar, limiteInicial = 6 }) {
  const [limite, setLimite] = useState(limiteInicial)
  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-4">
      <div className="flex items-center justify-between gap-3 mb-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900">Abastecimentos (envios para o Full)</h3>
          <p className="text-xs text-slate-500">Entram no saldo quando o estoque fica disponível, pela quantidade “Disponível”.</p>
        </div>
        <Button size="sm" icon={Plus} onClick={onNovo}>Lançar abastecimento</Button>
      </div>
      {envios.length === 0 ? (
        <EmptyState icon={Truck} title={loading ? 'Carregando…' : 'Nenhum abastecimento lançado'} description="Lance os envios com os dados da tela Fulfillment > Abastecimentos da Magalu." />
      ) : (
        <ul className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {envios.slice(0, limite).map((e) => (
            <li key={e.id}>
              <button type="button" onClick={() => onEditar(e)} className="w-full text-left rounded-xl border border-slate-200 p-3 hover:shadow-md transition-shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mg-blue">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-900">#{e.codigo}</span>
                  <StatusBadge {...e.situacao} />
                </div>
                <p className="text-xs text-slate-500 mt-1">{[e.modalidade, e.cdDestino].filter(Boolean).join(' · ') || '—'}</p>
                <dl className="grid grid-cols-3 gap-2 mt-2 text-xs">
                  <div><dt className="text-slate-400">Abastecimento</dt><dd className="font-semibold">{dia(e.dataAbastecimento)}</dd></div>
                  <div><dt className="text-slate-400">Chegada ao CD</dt><dd className="font-semibold">{dia(e.chegadaCd)}</dd></div>
                  <div><dt className="text-slate-400">Disponível</dt><dd className="font-semibold">{e.disponivelEm ? dataHora(e.disponivelEm) : '—'}</dd></div>
                </dl>
                <div className="flex items-center justify-between mt-2 text-xs">
                  <span className="text-slate-600">
                    {e.itens.length} SKU(s) · <strong className="tabular-nums">{inteiro(e.totalDefinido)} un.</strong>
                    {e.liberado && e.totalDisponivel !== e.totalDefinido && <> · disponível <strong className="tabular-nums">{inteiro(e.totalDisponivel)}</strong></>}
                    {e.totalDivergencia ? <span className="text-rose-700"> · {e.totalDivergencia} com divergência</span> : null}
                  </span>
                  <Pencil aria-hidden="true" size={12} className="text-slate-400" />
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
      {envios.length > limite && (
        <div className="text-center mt-3">
          <button type="button" onClick={() => setLimite((l) => l + limiteInicial)} className="px-4 py-2 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50">
            {`Mostrar mais (${envios.length - limite} restantes)`}
          </button>
        </div>
      )}
    </div>
  )
}
