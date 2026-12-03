import { useState } from 'react'
import { Warehouse, ArrowLeftRight } from 'lucide-react'
import EmptyState from '../ui/EmptyState'
import { inteiro } from '../magalu/formatos'
import { nomeCd } from '../../features/estoqueFull/estoqueFull.mapper'
import DivergenciaBadge from './DivergenciaBadge'

const sinal = (v, s) => (v ? `${s}${inteiro(v)}` : inteiro(v))

export default function EstoqueFullTabela({ linhas, loading, pageSize, onAbrir, semFoto }) {
  const [limite, setLimite] = useState(pageSize)
  if (loading && linhas.length === 0) {
    return <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-400">Carregando estoque…</div>
  }
  if (linhas.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200">
        <EmptyState
          icon={Warehouse}
          title={semFoto ? 'Nenhuma planilha do Full ainda' : 'Nenhum SKU neste filtro'}
          description={semFoto ? 'Suba a planilha de Estoque do Fulfillment para começar o controle.' : 'A busca procura em todos os SKUs da planilha.'}
        />
      </div>
    )
  }
  return (
    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500 uppercase tracking-wide">
            <tr>
              <th className="text-left px-4 py-3 font-semibold">Produto</th>
              <th className="text-right px-4 py-3 font-semibold">1ª foto</th>
              <th className="text-right px-4 py-3 font-semibold">Abastecido</th>
              <th className="text-right px-4 py-3 font-semibold">Vendido</th>
              <th className="text-right px-4 py-3 font-semibold">Esperado</th>
              <th className="text-right px-4 py-3 font-semibold">No Full</th>
              <th className="text-right px-4 py-3 font-semibold">Diferença</th>
              <th className="text-left px-4 py-3 font-semibold">Vendas 30d por CD</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {linhas.slice(0, limite).map((l) => (
              <tr key={l.sku} className="align-top hover:bg-slate-50 cursor-pointer" onClick={() => onAbrir(l)}>
                <td className="px-4 py-3 min-w-[240px]">
                  <button type="button" className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mg-blue rounded" onClick={(e) => { e.stopPropagation(); onAbrir(l) }}>
                    <span className="block font-semibold text-slate-900 line-clamp-2">{l.titulo ?? 'Sem título'}</span>
                    <span className="block text-[11px] text-slate-400 font-mono">{l.sku}</span>
                  </button>
                  {l.emAndamento > 0 && <span className="block text-[11px] text-amber-700 mt-1">+{l.emAndamento} un. em abastecimento</span>}
                  {!!l.emRetorno30d && <span className="block text-[11px] text-blue-700 mt-1">{l.emRetorno30d} un. voltando ao CD</span>}
                  {l.fotos > 0 && !l.naUltimaFoto && <span className="block text-[11px] text-slate-500 mt-1">Fora da última planilha</span>}
                </td>
                <td className="px-4 py-3 text-right tabular-nums">{inteiro(l.inicial)}</td>
                <td className="px-4 py-3 text-right tabular-nums text-emerald-700">{sinal(l.enviado, '+')}</td>
                <td className="px-4 py-3 text-right tabular-nums text-rose-700">{sinal(l.vendido, '−')}</td>
                <td className="px-4 py-3 text-right tabular-nums font-semibold" title={l.motivo ?? undefined}>{inteiro(l.esperado)}</td>
                <td className="px-4 py-3 text-right tabular-nums">
                  <span className="font-semibold">{inteiro(l.informado)}</span>
                  {(l.bloqueado > 0 || l.emTransito > 0) && (
                    <span className="block text-[11px] text-slate-500">
                      {[l.bloqueado > 0 && `${l.bloqueado} bloq.`, l.emTransito > 0 && `${l.emTransito} em trânsito`].filter(Boolean).join(' · ')}
                    </span>
                  )}
                </td>
                <td className="px-4 py-3 text-right" title={l.motivo ?? undefined}><DivergenciaBadge valor={l.divergencia} /></td>
                <td className="px-4 py-3">
                  {l.porCd.length === 0
                    ? <span className="text-slate-400">—</span>
                    : (
                      <div className="flex flex-wrap gap-1">
                        {l.porCd.map((c) => (
                          <span key={c.cd ?? '-'} title={c.transferido ? 'CD sem abastecimento lançado deste SKU: recebeu por transferência da Magalu' : undefined}
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] whitespace-nowrap tabular-nums ${c.transferido ? 'bg-blue-50 text-blue-700' : 'bg-slate-100 text-slate-700'}`}>
                            {c.transferido && <ArrowLeftRight aria-hidden="true" size={10} />}
                            {nomeCd(c.cd)}: <strong>{c.unidades}</strong>
                          </span>
                        ))}
                      </div>
                    )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {linhas.length > limite && (
        <div className="p-3 text-center border-t border-slate-100">
          <button type="button" onClick={() => setLimite((x) => x + pageSize)} className="px-4 py-2 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50">
            {`Mostrar mais (${linhas.length - limite} restantes)`}
          </button>
        </div>
      )}
    </div>
  )
}
