import { describe, it, expect } from 'vitest'
import {
  mapEnvio, mapFoto, montarEstoqueFull, resumoEstoqueFull, filtrarEstoqueFull, saidasDoFull,
  lerPlanilhaFull, dataDaPlanilha, cdDoTexto, conferirLojaDaPlanilha,
  validarEnvio, envioParaForm, lerLinhasColadas, localBrtParaIso, isoParaLocalBrt,
} from './estoqueFull.mapper'

const T0 = '2026-12-01T15:00:00.000Z'
const T1 = '2026-12-02T15:00:00.000Z'
const T2 = '2026-12-03T15:00:00.000Z'
const AGORA = new Date('2026-12-03T18:00:00.000Z')

const foto = (id, lido_em, itens) => mapFoto({
  id, lido_em,
  full_foto_itens: itens.map(([sku, a_venda, bloqueado = 0, em_transito = 0]) => ({ sku, a_venda, bloqueado, em_transito, titulo: `Produto ${sku}` })),
})

// Entrega no formato medido em 03/12/2026 (payload cru de /seller/v1/orders).
const entrega = (sku, qtd, { full = true, cd = '300', status = 'approved', shipped = false, returns = [] } = {}) => ({
  status,
  branch: { external_id: cd },
  returns,
  shipping: {
    provider: { extras: { is_fulfillment: full } },
    logistic_network: { id: full ? 'fulfillment' : 'postagem' },
    ...(shipped ? { shipped_at: '2026-12-02T04:00:00Z' } : {}),
  },
  items: [{ info: { sku }, quantity: qtd }],
})
const pedido = (code, purchased_at, entregas, status = 'approved') => ({ order_id: `id-${code}`, status, purchased_at, payload: { code, deliveries: entregas } })
const envio = (codigo, disponivel_em, itens, cd_destino = 'CD 300') => mapEnvio({ id: codigo, codigo, cd_destino, disponivel_em, full_envio_itens: itens })

describe('estoqueFull: saídas do Full nos pedidos', () => {
  it('separa venda do Full, venda do estoque próprio, cancelamento e retorno ao CD', () => {
    const { vendas, retornos } = saidasDoFull([
      pedido('1', T0, [entrega('A', 2)]),
      pedido('2', T0, [entrega('A', 5, { full: false, cd: '106500' })]),
      pedido('3', T0, [entrega('A', 1, { status: 'cancelled' })]),
      pedido('4', T0, [entrega('A', 1, { status: 'cancelled', returns: [{ date: '2026-11-24T21:02:26Z' }] })]),
      pedido('5', T0, [entrega('A', 3)], 'new'),
    ])
    expect(vendas).toEqual([{ sku: 'A', quando: T0, compraEm: T0, unidades: 2, cd: '300', pedido: '1' }])
    expect(retornos).toMatchObject([{ sku: 'A', unidades: 1, cd: '300', pedido: '4', quando: '2026-11-24T21:02:26Z' }])
  })
})

describe('estoqueFull: conta entre fotos', () => {
  it('1ª foto + abastecimento − vendas do Full bate com a última foto', () => {
    const r = montarEstoqueFull({
      fotos: [foto('f0', T0, [['7980', 20]]), foto('f2', T2, [['7980', 72, 3]])],
      envios: [envio('258876', '2026-12-02T12:00:00.000Z', [{ sku: '7980', quantidade: 60, disponivel: 60 }])],
      pedidos: [
        pedido('1', '2026-12-01T18:00:00.000Z', [entrega('7980', 3)]),
        pedido('2', '2026-12-02T20:00:00.000Z', [entrega('7980', 2, { cd: '991' })]),
        pedido('3', '2026-12-02T21:00:00.000Z', [entrega('7980', 9, { full: false })]),
      ],
      agora: AGORA,
    })
    const l = r.linhas[0]
    expect(l).toMatchObject({ inicial: 20, enviado: 60, vendido: 5, esperado: 75, informado: 75, divergencia: 0, aVenda: 72, bloqueado: 3 })
    expect(l.porCd).toEqual([{ cd: '300', unidades: 3, transferido: false }, { cd: '991', unidades: 2, transferido: true }])
    expect(l.extrato.map((e) => e.tipo)).toEqual(['foto', 'venda', 'envio', 'venda', 'foto'])
  })

  it('saldo corrido: sobra antes do último abastecimento + o que chegou − vendas depois', () => {
    const r = montarEstoqueFull({
      fotos: [foto('f0', T0, [['7980', 20]]), foto('f2', T2, [['7980', 72, 3]])],
      envios: [envio('258876', '2026-12-02T12:00:00.000Z', [{ sku: '7980', quantidade: 60, disponivel: 60 }])],
      pedidos: [
        pedido('1', '2026-12-01T18:00:00.000Z', [entrega('7980', 3)]),
        pedido('2', '2026-12-02T20:00:00.000Z', [entrega('7980', 2)]),
      ],
      agora: AGORA,
    })
    const l = r.linhas[0]
    expect(l.corrido).toEqual({ tinha: 17, entrou: 60, outrosEnvios: 0, vendido: 2, desde: '2026-12-02T12:00:00.000Z' })
    expect(l.corrido.tinha + l.corrido.entrou + l.corrido.outrosEnvios - l.corrido.vendido).toBe(l.esperado)
    expect(l.ultimoAbastecimento).toMatchObject({ quantidade: 60, codigo: '258876', cd: '300' })
  })

  it('vendeu mais do que tinha: avisa que falta abastecimento lançado', () => {
    const r = montarEstoqueFull({
      fotos: [foto('f0', T0, [['A', 1]]), foto('f2', T2, [['A', 14]])],
      envios: [],
      pedidos: [pedido('1', '2026-12-02T18:00:00.000Z', [entrega('A', 2)])],
      agora: AGORA,
    })
    expect(r.linhas[0]).toMatchObject({ esperado: -1, divergencia: 15, corrido: { tinha: 1, entrou: 0, vendido: 2 } })
    expect(r.linhas[0].alerta).toMatch(/abastecimento/)
  })

  it('em trânsito é transferência entre CDs: segue no saldo, sem falta falsa', () => {
    const r = montarEstoqueFull({
      fotos: [foto('f0', T0, [['6373', 97, 1]]), foto('f2', T2, [['6373', 89, 1, 8]])],
      envios: [], pedidos: [], agora: AGORA,
    })
    expect(r.linhas[0]).toMatchObject({ informado: 98, esperado: 98, divergencia: 0, emTransito: 8 })
  })

  it('bloqueado e em transferência: desde qual planilha, e o filtro para cobrar', () => {
    const T1 = '2026-12-02T12:00:00.000Z'
    const r = montarEstoqueFull({
      fotos: [foto('f0', T0, [['A', 5, 0, 8], ['B', 5, 2]]), foto('f1', T1, [['A', 5, 0, 8], ['B', 5]]), foto('f2', T2, [['A', 5, 1, 8], ['B', 5, 2], ['C', 5]])],
      envios: [], pedidos: [], agora: AGORA,
    })
    const por = Object.fromEntries(r.linhas.map((l) => [l.sku, l]))
    expect(por.A.transitoDesde).toEqual({ quando: T0, primeiraPlanilha: true })
    expect(por.A.bloqueadoDesde).toEqual({ quando: T2, primeiraPlanilha: false })
    expect(por.B.bloqueadoDesde).toEqual({ quando: T2, primeiraPlanilha: false })
    expect(por.C.bloqueadoDesde).toBeNull()
    expect(filtrarEstoqueFull(r.linhas, { filtro: 'cobrar' }).map((l) => l.sku).sort()).toEqual(['A', 'B'])
  })

  it('a diferença aparece no intervalo entre as fotos em que surgiu', () => {
    const r = montarEstoqueFull({
      fotos: [foto('f0', T0, [['A', 10]]), foto('f1', T1, [['A', 9]]), foto('f2', T2, [['A', 7]])],
      envios: [],
      pedidos: [pedido('1', '2026-12-01T20:00:00.000Z', [entrega('A', 1)])],
      agora: AGORA,
    })
    const l = r.linhas[0]
    expect(l).toMatchObject({ esperado: 9, informado: 7, divergencia: -2 })
    expect(l.extrato.filter((e) => e.tipo === 'ajuste')).toEqual([expect.objectContaining({ quando: T2, quantidade: -2 })])
  })

  it('só uma foto: sem divergência (null, não zero) e com o motivo', () => {
    const r = montarEstoqueFull({ fotos: [foto('f0', T0, [['A', 10]])], envios: [], pedidos: [], agora: AGORA })
    expect(r.linhas[0].divergencia).toBeNull()
    expect(r.linhas[0].motivo).toMatch(/Só uma foto/)
  })

  it('sem acesso a pedidos o esperado fica indisponível', () => {
    const r = montarEstoqueFull({ fotos: [foto('f0', T0, [['A', 10]]), foto('f1', T1, [['A', 10]])], envios: [], pedidos: null, agora: AGORA })
    expect(r.linhas[0]).toMatchObject({ esperado: null, divergencia: null, vendido30d: null })
    expect(r.linhas[0].motivo).toMatch(/pedidos/)
  })

  it('retorno ao CD não conta como venda e aparece no extrato', () => {
    const r = montarEstoqueFull({
      fotos: [foto('f0', T0, [['A', 10]]), foto('f2', T2, [['A', 10]])],
      envios: [],
      pedidos: [pedido('9', '2026-12-01T16:00:00.000Z', [entrega('A', 1, { status: 'cancelled', shipped: true, returns: [{ date: '2026-12-02T10:00:00Z' }] })])],
      agora: AGORA,
    })
    expect(r.linhas[0]).toMatchObject({ vendido: 0, divergencia: 0, emRetorno30d: 1 })
    expect(r.linhas[0].extrato.some((e) => e.tipo === 'retorno')).toBe(true)
  })

  it('SKU parado fica fora de "ativos", mas a busca acha', () => {
    const r = montarEstoqueFull({ fotos: [foto('f0', T0, [['7980', 32], ['6127', 0]])], envios: [], pedidos: [], agora: AGORA })
    expect(filtrarEstoqueFull(r.linhas, { filtro: 'ativos' }).map((l) => l.sku)).toEqual(['7980'])
    expect(filtrarEstoqueFull(r.linhas, { filtro: 'ativos', busca: '6127' }).map((l) => l.sku)).toEqual(['6127'])
    expect(filtrarEstoqueFull(r.linhas, { filtro: 'todos' })).toHaveLength(2)
  })

  it('abastecimento em andamento aparece mesmo sem foto do SKU', () => {
    const e = envio('260430', null, [{ sku: '7246', titulo: 'Radio', quantidade: 13 }])
    const r = montarEstoqueFull({ fotos: [], envios: [e], pedidos: [], agora: AGORA })
    expect(r.linhas[0]).toMatchObject({ sku: '7246', emAndamento: 13, informado: null, titulo: 'Radio' })
    expect(resumoEstoqueFull(r.linhas, [e])).toMatchObject({ emAndamento: 13, enviosEmAndamento: 1, unidadesFull: null })
  })
})

describe('estoqueFull: planilha do painel', () => {
  const cab = ['Última atualização', 'Código referência do produto', 'Código Magalu do produto', 'Descrição do produto', 'Reposição sug.', 'Esgota em', 'Programado', 'Venda últimos 30 dias', 'À venda', 'Bloqueado', 'Em trânsito', 'Perfil do produto']

  it('lê o formato exportado pela Magalu (03/12/2026)', () => {
    const r = lerPlanilhaFull([cab,
      ['03/12/2026 12:47:33', '7980', 'khh5df07fg', 'Fogão Industrial 2 Bocas', '109', 'Até 2 semanas', '0', '92', '32', '1', '0', 'leve'],
      ['03/12/2026 12:47:33', '6127', 'cakda33dag', 'Estante', '0', 'Estoque Suficiente', '0', '0', '0', '0', '0', 'leve'],
    ])
    expect(r.lidoEm).toBe('2026-12-03T15:47:33.000Z')
    expect(r.itens[0]).toEqual({ sku: '7980', codigo_magalu: 'khh5df07fg', titulo: 'Fogão Industrial 2 Bocas', a_venda: 32, bloqueado: 1, em_transito: 0, programado: 0, venda_30d: 92 })
  })

  it('recusa planilha sem as colunas, com SKU repetido ou saldo ilegível', () => {
    expect(lerPlanilhaFull([['SKU', 'Qtd']]).erro).toMatch(/Código referência/)
    expect(lerPlanilhaFull([cab, ['03/12/2026 12:47:33', 'A', '', '', '', '', '', '', '1', '0', '0'], ['03/12/2026 12:47:33', 'A', '', '', '', '', '', '', '1', '0', '0']]).erro).toMatch(/duas vezes/)
    expect(lerPlanilhaFull([cab, ['03/12/2026 12:47:33', 'A', '', '', '', '', '', '', '', '0', '0']]).erro).toMatch(/ilegível/)
  })

  it('desconfia de planilha de outra loja (maioria dos SKUs fora do catálogo)', () => {
    const catalogo = new Map([['6373', 'Tábua'], ['7701', 'Tábua'], ['6131', 'Grade']])
    expect(conferirLojaDaPlanilha([{ sku: '6373' }, { sku: '7701' }, { sku: '9999' }], catalogo)).toEqual({ total: 3, naLoja: 2, suspeita: false })
    expect(conferirLojaDaPlanilha([{ sku: '6373' }, { sku: '7980' }, { sku: '7602' }], catalogo)).toMatchObject({ naLoja: 1, suspeita: true })
    expect(conferirLojaDaPlanilha([{ sku: '7980' }], new Map()).suspeita).toBe(false)
  })

  it('datas e CD', () => {
    expect(dataDaPlanilha('03/12/2026 12:47:33')).toBe('2026-12-03T15:47:33.000Z')
    expect(dataDaPlanilha('lixo')).toBeNull()
    expect(cdDoTexto('CD 300 - Louveira')).toBe('300')
    expect(cdDoTexto('')).toBeNull()
  })
})

describe('estoqueFull: abastecimento', () => {
  it('liberado exige disponível em cada item', () => {
    const form = { ...envioParaForm(null), codigo: '258876', disponivel_em: '2026-11-19T14:36', itens: [{ sku: '7980', titulo: '', quantidade: '60', divergencia: '', disponivel: '' }] }
    expect(validarEnvio(form).erro).toMatch(/Disponível/)
    const ok = validarEnvio({ ...form, itens: [{ ...form.itens[0], disponivel: '60' }] })
    expect(ok.envio.disponivel_em).toBe('2026-11-19T17:36:00.000Z')
    expect(ok.itens).toEqual([{ sku: '7980', titulo: null, quantidade: 60, divergencia: null, disponivel: 60 }])
  })

  it('SKU repetido e quantidade zero são recusados', () => {
    const base = { ...envioParaForm(null), codigo: '1' }
    expect(validarEnvio({ ...base, itens: [{ sku: 'A', titulo: '', quantidade: '0', divergencia: '', disponivel: '' }] }).erro).toMatch(/maior que zero/)
    const it = { sku: 'A', titulo: '', quantidade: '1', divergencia: '', disponivel: '' }
    expect(validarEnvio({ ...base, itens: [it, it] }).erro).toMatch(/repetido/)
  })

  it('cola a tabela da tela da Magalu e o formato curto', () => {
    const magalu = [
      'Produto\tCód. seller\tNota Fiscal\tQtde. definida\tDivergências\tEm processamento\tDisponível',
      'Radio Automotivo Aparelho Pi...\t7246\t7246\t13\t-\t-\t-',
      'Radio Pioneer Automotivo Mp3...\t7548x4559\t7548x4559\t10\t10\t0\t10',
      'TOTAL\t\t\t54\t0\t0\t0',
    ].join('\n')
    expect(lerLinhasColadas(magalu).itens).toEqual([
      { titulo: 'Radio Automotivo Aparelho Pi...', sku: '7246', quantidade: '13', divergencia: '', disponivel: '' },
      { titulo: 'Radio Pioneer Automotivo Mp3...', sku: '7548x4559', quantidade: '10', divergencia: '10', disponivel: '10' },
    ])
    expect(lerLinhasColadas('6117;10\n6119  15').itens.map((i) => [i.sku, i.quantidade])).toEqual([['6117', '10'], ['6119', '15']])
  })

  it('data/hora em Brasília ida e volta', () => {
    expect(isoParaLocalBrt(localBrtParaIso('2026-12-03T04:30'))).toBe('2026-12-03T04:30')
  })
})
