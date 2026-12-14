import { describe, expect, it } from 'vitest'
import { renderToString } from 'react-dom/server'
import EstoqueFullTabela from './EstoqueFullTabela'
import EstoqueFullKpis from './EstoqueFullKpis'
import FotosBarra from './FotosBarra'
import { mapFoto, montarEstoqueFull, resumoEstoqueFull } from '../../features/estoqueFull/estoqueFull.mapper'

const foto = (id, lido_em, itens) => mapFoto({ id, lido_em, arquivo: 'estoque.xlsx',
  full_foto_itens: itens.map(([sku, a_venda, bloqueado]) => ({ sku, a_venda, bloqueado, em_transito: 0, titulo: `Produto ${sku}` })) })
const entrega = (sku, qtd, cd) => ({ status: 'approved', branch: { external_id: cd }, shipping: { provider: { extras: { is_fulfillment: true } } }, items: [{ info: { sku }, quantity: qtd }] })

describe('telas do Estoque Full renderizam com dado real, nulo e vazio', () => {
  const fotos = [foto('f0', '2026-12-01T15:00:00Z', [['7980', 40, 0], ['6127', 0, 0]]), foto('f1', '2026-12-03T15:47:33Z', [['7980', 32, 1], ['6127', 0, 0]])]
  const pedidos = [{ order_id: 'x', status: 'approved', purchased_at: '2026-12-02T12:00:00Z', payload: { code: '1', deliveries: [entrega('7980', 5, '300')] } }]
  const { linhas, ultimaFoto } = montarEstoqueFull({ fotos, envios: [], pedidos, agora: new Date('2026-12-03T18:00:00Z') })

  it('tabela, KPIs e fotos (o extrato abre em Modal com portal: conferido pela conta)', () => {
    const l = linhas.find((x) => x.sku === '7980')
    expect(l.divergencia).toBe(-2)
    const html = renderToString(
      <>
        <FotosBarra fotos={fotos} ultimaFoto={ultimaFoto} onSubir={async () => null} onExcluir={async () => {}} />
        <EstoqueFullKpis resumo={resumoEstoqueFull(linhas, [])} loading={false} />
        <EstoqueFullTabela linhas={linhas} loading={false} pageSize={50} onAbrir={() => {}} />
      </>,
    )
    expect(html).toContain('Produto 7980')
    expect(html).toContain('Deveria ter')
    expect(html).toContain('40 em 01/12/26 − 5 vendidas')
    expect(html).toContain('1 bloqueada(s) desde 03/12/26')
    expect(l.extrato.map((e) => e.tipo)).toEqual(['foto', 'venda', 'ajuste', 'foto'])
  })

  it('sem planilha e sem pedidos', () => {
    const vazio = montarEstoqueFull({ fotos: [], envios: [], pedidos: null })
    const html = renderToString(
      <>
        <FotosBarra fotos={[]} ultimaFoto={null} onSubir={async () => null} onExcluir={async () => {}} />
        <EstoqueFullKpis resumo={resumoEstoqueFull(vazio.linhas, [])} loading={false} />
        <EstoqueFullTabela linhas={[]} loading={false} pageSize={50} onAbrir={() => {}} semFoto />
      </>,
    )
    expect(html).toContain('Nenhuma planilha do Full ainda')
    expect(html).toContain('Suba a planilha')
  })
})
