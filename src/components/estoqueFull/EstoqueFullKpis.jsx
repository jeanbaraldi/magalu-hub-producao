import { Warehouse, Truck, AlertTriangle, ShoppingCart } from 'lucide-react'
import MetricCard from '../ui/MetricCard'
import { inteiro } from '../magalu/formatos'

export default function EstoqueFullKpis({ resumo, loading }) {
  const v = (x) => (loading ? '…' : x)
  const partes = [resumo.bloqueado ? `${inteiro(resumo.bloqueado)} bloqueado` : null, resumo.emTransito ? `${inteiro(resumo.emTransito)} em transferência` : null].filter(Boolean)
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      <MetricCard
        size="sm" title="Unidades no Full" value={v(inteiro(resumo.unidadesFull))} icon={Warehouse}
        iconColor="text-violet-600" iconBg="bg-violet-50"
        subtitle={resumo.unidadesFull == null ? 'Suba a planilha do Fulfillment' : `${resumo.skusComSaldo} SKU(s) com saldo${partes.length ? ` · ${partes.join(' · ')}` : ''}`}
      />
      <MetricCard
        size="sm" title="Vendido do Full (30d)" value={v(inteiro(resumo.vendido30d))} icon={ShoppingCart}
        iconColor="text-blue-600" iconBg="bg-blue-50"
        subtitle={resumo.emRetorno30d ? `${inteiro(resumo.emRetorno30d)} un. voltando ao CD (cancelado após despacho)` : 'só entregas que saíram dos CDs da Magalu'}
      />
      <MetricCard
        size="sm" title="Em abastecimento" value={v(inteiro(resumo.emAndamento))} icon={Truck}
        iconColor="text-amber-600" iconBg="bg-amber-50"
        subtitle={`${resumo.enviosEmAndamento} envio(s) sem estoque disponível`}
      />
      <MetricCard
        size="sm" title="SKUs com diferença" value={v(inteiro(resumo.comDivergencia))} icon={AlertTriangle}
        iconColor="text-rose-600" iconBg="bg-rose-50"
        subtitle={resumo.faltam || resumo.sobram ? `faltam ${inteiro(resumo.faltam)} · sobram ${inteiro(resumo.sobram)} un.` : 'esperado × planilha'}
      />
    </div>
  )
}
