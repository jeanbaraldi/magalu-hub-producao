import { ScrollText } from 'lucide-react'
import Modal from '../ui/Modal'
import { inteiro, dataHora } from '../magalu/formatos'
import DivergenciaBadge from './DivergenciaBadge'

const TIPO = {
  inicial: { label: 'Saldo inicial', cls: 'bg-slate-100 text-slate-700' },
  envio: { label: 'Abastecimento', cls: 'bg-emerald-50 text-emerald-700' },
  venda: { label: 'Venda', cls: 'bg-rose-50 text-rose-700' },
  transferencia: { label: 'Transferência', cls: 'bg-blue-50 text-blue-700' },
  ajuste: { label: 'Sem explicação', cls: 'bg-amber-50 text-amber-700' },
}

function qtd(e) {
  if (e.tipo === 'transferencia') return <span className="text-slate-400">±0</span>
  if (e.quantidade == null) return '—'
  if (e.tipo === 'inicial') return inteiro(e.quantidade)
  return `${e.quantidade > 0 ? '+' : '−'}${inteiro(Math.abs(e.quantidade))}`
}

/** Extrato de um SKU: de onde vem o saldo esperado e o que não se explica. */
export default function ExtratoModal({ linha, onClose }) {
  if (!linha) return null
  return (
    <Modal open onClose={onClose} side size="xl">
      <Modal.Header icon={ScrollText} iconColor="text-white" title={linha.titulo ?? linha.sku} subtitle={`SKU ${linha.sku} · extrato do estoque Full`} onClose={onClose} />
      <Modal.Body className="space-y-4">
        {!linha.acompanhado ? (
          <p className="text-sm text-slate-600">{linha.motivo}</p>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
              <Caixa titulo="Esperado" valor={inteiro(linha.esperado)} />
              <Caixa titulo="Magalu informa" valor={inteiro(linha.informado)} />
              <Caixa titulo="Divergência" valor={<DivergenciaBadge valor={linha.divergencia} />} />
              <Caixa titulo="Em abastecimento" valor={inteiro(linha.emAndamento)} />
            </div>
            {linha.motivo && <p className="text-xs text-amber-700 bg-amber-50 rounded-lg px-3 py-2">{linha.motivo}</p>}
            {linha.porCd.length > 0 && (
              <p className="text-xs text-slate-500">Hoje por CD: {linha.porCd.map((c) => `${c.cd}: ${c.quantidade}`).join(' · ')} (leitura de {dataHora(linha.lidoEm)})</p>
            )}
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
            <p className="text-xs text-slate-400">
              Esperado = saldo inicial + abastecimentos liberados − vendas, até a última leitura da Magalu. Transferência entre CDs não muda o total.
              Linhas “sem explicação” mostram onde a diferença apareceu: devolução que não chegou ao cliente, ajuste ou avaria.
            </p>
          </>
        )}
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
