import { useState } from 'react'
import { Warehouse, AlertTriangle } from 'lucide-react'
import EmptyState from '../ui/EmptyState'
import { inteiro, dataHora } from '../magalu/formatos'
import DivergenciaBadge from './DivergenciaBadge'

const dia = (iso) => (iso ? dataHora(iso).split(/[ ,]/)[0] : '—')

// Unidade presa (bloqueada ou em transferência entre CDs) e desde qual planilha: base para cobrar a Magalu.
function Parado({ qtd, rotulo, desde }) {
  return (
    <span className="block text-[11px] text-amber-700" title="Data da primeira planilha em que apareceu, sem interrupção até hoje">
      {`${inteiro(qtd)} ${rotulo}${desde ? ` desde ${desde.primeiraPlanilha ? 'antes de ' : ''}${dia(desde.quando)}` : ''}`}
    </span>
  )
}

/** "17 que sobrava + 60 que chegou − 2 vendidas": a conta escrita, do jeito que a equipe confere. */
function ContaCorrida({ c, temEnvio }) {
  const partes = [`${inteiro(c.tinha)} ${temEnvio ? 'que sobrava' : `em ${dia(c.desde)}`}`]
  if (c.entrou) partes.push(`+ ${inteiro(c.entrou)} que chegou`)
  if (c.outrosEnvios) partes.push(`+ ${inteiro(c.outrosEnvios)} de outros envios`)
  partes.push(`− ${inteiro(c.vendido)} vendida${c.vendido === 1 ? '' : 's'}`)
  return <span className="block text-[11px] text-slate-500 font-normal whitespace-nowrap">{partes.join(' ')}</span>
}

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
              <th className="text-left px-4 py-3 font-semibold">Último abastecimento</th>
              <th className="text-right px-4 py-3 font-semibold">Deveria ter</th>
              <th className="text-right px-4 py-3 font-semibold">No Full hoje</th>
              <th className="text-right px-4 py-3 font-semibold">Diferença</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {linhas.slice(0, limite).map((l) => {
              const ua = l.ultimoAbastecimento
              return (
                <tr key={l.sku} className="align-top hover:bg-slate-50 cursor-pointer" onClick={() => onAbrir(l)}>
                  <td className="px-4 py-3 min-w-[240px]">
                    <button type="button" className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mg-blue rounded" onClick={(e) => { e.stopPropagation(); onAbrir(l) }}>
                      <span className="block font-semibold text-slate-900 line-clamp-2">{l.titulo ?? 'Sem título'}</span>
                      <span className="block text-[11px] text-slate-400 font-mono">{l.sku}</span>
                    </button>
                    {l.emAndamento > 0 && <span className="block text-[11px] text-amber-700 mt-1">+{l.emAndamento} un. a caminho (abastecimento em andamento)</span>}
                    {!!l.emRetorno30d && <span className="block text-[11px] text-blue-700 mt-1">{l.emRetorno30d} un. voltando ao CD</span>}
                    {l.fotos > 0 && !l.naUltimaFoto && <span className="block text-[11px] text-slate-500 mt-1">Fora da última planilha</span>}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {ua
                      ? (<><span className="font-semibold text-emerald-700">+{inteiro(ua.quantidade)} un.</span><span className="block text-[11px] text-slate-500">{dia(ua.quando)} · #{ua.codigo}</span></>)
                      : <span className="text-slate-400">Nenhum lançado</span>}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums" title={l.motivo ?? undefined}>
                    <span className="text-base font-bold">{inteiro(l.esperado)}</span>
                    {l.corrido && <ContaCorrida c={l.corrido} temEnvio={l.corrido.entrou > 0} />}
                    {!l.corrido && l.motivo && <span className="block text-[11px] text-slate-400 max-w-[220px] ml-auto">{l.motivo}</span>}
                    {l.alerta && (
                      <span className="mt-1 inline-flex items-center gap-1 text-[11px] text-amber-700">
                        <AlertTriangle aria-hidden="true" size={11} /> {l.alerta}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    <span className="text-base font-bold">{inteiro(l.informado)}</span>
                    {l.bloqueado > 0 && <Parado qtd={l.bloqueado} rotulo="bloqueada(s)" desde={l.bloqueadoDesde} />}
                    {l.emTransito > 0 && <Parado qtd={l.emTransito} rotulo="em transferência" desde={l.transitoDesde} />}
                  </td>
                  <td className="px-4 py-3 text-right" title={l.motivo ?? undefined}><DivergenciaBadge valor={l.divergencia} /></td>
                </tr>
              )
            })}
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
