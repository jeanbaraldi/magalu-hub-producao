import { Warehouse, Truck, AlertTriangle, ArrowLeftRight } from 'lucide-react'
import MetricCard from '../ui/MetricCard'
import { inteiro, dataHora } from '../magalu/formatos'

export default function EstoqueFullKpis({ resumo, loading, janelaDias }) {
  const v = (x) => (loading ? '…' : x)
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      <MetricCard
        size="sm" title="Unidades no Full" value={v(inteiro(resumo.unidadesFull))} icon={Warehouse}
        iconColor="text-violet-600" iconBg="bg-violet-50"
        subtitle={resumo.ultimaLeitura ? `Leitura da Magalu: ${dataHora(resumo.ultimaLeitura)}` : 'Sem leitura por CD ainda'}
      />
      <MetricCard
        size="sm" title="Em andamento" value={v(inteiro(resumo.emAndamento))} icon={Truck}
        iconColor="text-amber-600" iconBg="bg-amber-50"
        subtitle={`${resumo.enviosEmAndamento} abastecimento(s) sem estoque disponível`}
      />
      <MetricCard
        size="sm" title="SKUs com divergência" value={v(inteiro(resumo.comDivergencia))} icon={AlertTriangle}
        iconColor="text-rose-600" iconBg="bg-rose-50"
        subtitle={resumo.semCalculo > 0 ? `${resumo.semCalculo} SKU(s) sem cálculo` : `de ${resumo.acompanhados} acompanhado(s)`}
      />
      <MetricCard
        size="sm" title={`Transferidas entre CDs (${janelaDias}d)`} value={v(inteiro(resumo.transferidasJanela))} icon={ArrowLeftRight}
        iconColor="text-blue-600" iconBg="bg-blue-50" subtitle="unidades, detecção provável"
      />
    </div>
  )
}
