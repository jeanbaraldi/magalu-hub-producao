import { useMemo, useState } from 'react'
import ChipGroup from '../components/magalu/ChipGroup'
import SearchInput from '../components/ui/SearchInput'
import EstoqueFullKpis from '../components/estoqueFull/EstoqueFullKpis'
import EstoqueFullTabela from '../components/estoqueFull/EstoqueFullTabela'
import ExtratoModal from '../components/estoqueFull/ExtratoModal'
import EnviosLista from '../components/estoqueFull/EnviosLista'
import EnvioModal from '../components/estoqueFull/EnvioModal'
import TransferenciasLista from '../components/estoqueFull/TransferenciasLista'
import { filtrarEstoqueFull } from '../features/estoqueFull/estoqueFull.mapper'
import { FILTROS_FULL, JANELA_TRANSFERENCIAS_DIAS, PAGE_SIZE_FULL } from '../features/estoqueFull/estoqueFull.constants'

/** Aba "Estoque Full" de Anúncios: saldo por CD, abastecimentos, vendas e transferências. */
export default function AnunciosEstoqueFull({ dados }) {
  const { linhas, transferencias, envios, resumo, titulos, loading, error, semAcessoPedidos, salvarEnvio, excluirEnvio } = dados
  const [filtro, setFiltro] = useState('todos')
  const [busca, setBusca] = useState('')
  const [aberto, setAberto] = useState(null)
  const [modal, setModal] = useState(null) // { envio: null | envio, chave }
  const filtradas = useMemo(() => filtrarEstoqueFull(linhas, { filtro, busca }), [linhas, filtro, busca])
  const linhaAberta = aberto ? linhas.find((l) => l.sku === aberto) ?? null : null

  return (
    <div className="space-y-5">
      <EstoqueFullKpis resumo={resumo} loading={loading} janelaDias={JANELA_TRANSFERENCIAS_DIAS} />
      {error && <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-700">Erro ao carregar o estoque Full: {error}</div>}
      {semAcessoPedidos && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-sm text-amber-800">
          Seu acesso não inclui pedidos: o saldo por CD e os abastecimentos aparecem, mas o esperado e a divergência ficam sem cálculo.
        </div>
      )}
      <EnviosLista
        envios={envios} loading={loading}
        onNovo={() => setModal({ envio: null, chave: Date.now() })}
        onEditar={(e) => setModal({ envio: e, chave: Date.now() })}
      />
      <div className="flex flex-wrap items-center gap-3">
        <ChipGroup ariaLabel="Filtro do estoque Full" options={FILTROS_FULL} value={filtro} onChange={setFiltro} />
        <div className="flex-1 min-w-[200px]">
          <SearchInput value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por título ou SKU" />
        </div>
      </div>
      <EstoqueFullTabela key={`${filtro}|${busca}`} linhas={filtradas} loading={loading} pageSize={PAGE_SIZE_FULL} onAbrir={(l) => setAberto(l.sku)} />
      <TransferenciasLista transferencias={transferencias} titulos={titulos} />
      <ExtratoModal linha={linhaAberta} onClose={() => setAberto(null)} />
      {modal && (
        <EnvioModal
          key={modal.chave} open envio={modal.envio} titulos={titulos}
          onClose={() => setModal(null)}
          onSalvar={salvarEnvio}
          onExcluir={() => excluirEnvio(modal.envio.id)}
        />
      )}
    </div>
  )
}
