import { ScrollText } from 'lucide-react'
import Modal from '../ui/Modal'
import { inteiro, dataHora } from '../magalu/formatos'
import { nomeCd } from '../../features/estoqueFull/estoqueFull.mapper'
import DivergenciaBadge from './DivergenciaBadge'

const TIPO = {
  foto: { label: 'Planilha', cls: 'bg-violet-50 text-violet-700' },
  envio: { label: 'Abastecimento', cls: 'bg-emerald-50 text-emerald-700' },
  venda: { label: 'Venda Full', cls: 'bg-rose-50 text-rose-700' },
  retorno: { label: 'Retorno ao CD', cls: 'bg-blue-50 text-blue-700' },
  ajuste: { label: 'Sem explicação', cls: 'bg-amber-50 text-amber-700' },
}

function qtd(e) {
  if (e.quantidade == null) return '—'
  if (e.tipo === 'foto') return `= ${inteiro(e.quantidade)}`
  if (e.neutro) return <span className="text-slate-400">({inteiro(e.quantidade)})</span>
  return `${e.quantidade > 0 ? '+' : '−'}${inteiro(Math.abs(e.quantidade))}`
}

/** Extrato de um SKU: de onde vem o esperado e em que intervalo a diferença apareceu. */
export default function ExtratoModal({ linha, onClose }) {
  if (!linha) return null
  return (
    <Modal open onClose={onClose} side size="xl">
      <Modal.Header icon={ScrollText} iconColor="text-white" title={linha.titulo ?? linha.sku} subtitle={`SKU ${linha.sku}${linha.codigoMagalu ? ` · Magalu ${linha.codigoMagalu}` : ''} · extrato do Full`} onClose={onClose} />
      <Modal.Body className="space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
          <Caixa titulo="Deveria ter" valor={inteiro(linha.esperado)} />
          <Caixa titulo="No Full (planilha)" valor={inteiro(linha.informado)} />
          <Caixa titulo="Diferença" valor={<DivergenciaBadge valor={linha.divergencia} />} />
          <Caixa titulo="Em abastecimento" valor={inteiro(linha.emAndamento)} />
        </div>
        {linha.motivo && <p className="text-xs text-amber-700 bg-amber-50 rounded-lg px-3 py-2">{linha.motivo}</p>}
        {linha.porCd.length > 0 && (
          <p className="text-xs text-slate-500">
            Vendas do Full nos últimos 30 dias: {linha.porCd.map((c) => `${nomeCd(c.cd)}: ${c.unidades}${c.transferido ? ' (transferido)' : ''}`).join(' · ')}
            {linha.venda30dMagalu != null && <> · a planilha da Magalu diz {linha.venda30dMagalu}</>}
          </p>
        )}
        {linha.extrato.length > 0 && (
          <ol className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
            {linha.extrato.map((e, i) => (
              <li key={i} className="flex items-start gap-3 px-3 py-2.5 text-sm">
                <span className="w-24 shrink-0 text-xs text-slate-500 tabular-nums">{dataHora(e.quando)}</span>
                <span className={`shrink-0 px-1.5 py-0.5 rounded text-[11px] font-semibold ${TIPO[e.tipo].cls}`}>{TIPO[e.tipo].label}</span>
                <span className="flex-1 text-slate-700">{e.descricao}</span>
                <span className="shrink-0 font-semibold tabular-nums">{qtd(e)}</span>
              </li>
            ))}
          </ol>
        )}
        <p className="text-xs text-slate-400">
          Deveria ter = sobra calculada + cada abastecimento quando fica disponível − vendas que saíram do Full, desde a 1ª planilha.
          A sobra é sempre a calculada, nunca o número da Magalu: unidade perdida não some da conta. No Full = “À venda” + “Bloqueado”.
          Venda do seu estoque próprio não entra. Pedido cancelado depois de despachado volta ao CD e não conta como venda.
          “Sem explicação” mostra entre quais planilhas a diferença apareceu.
        </p>
      </Modal.Body>
    </Modal>
  )
}

function Caixa({ titulo, valor }) {
  return (
    <div className="rounded-xl border border-slate-200 p-3">
      <p className="text-[11px] text-slate-500">{titulo}</p>
      <div className="text-lg font-bold tabular-nums mt-0.5">{valor}</div>
    </div>
  )
}
