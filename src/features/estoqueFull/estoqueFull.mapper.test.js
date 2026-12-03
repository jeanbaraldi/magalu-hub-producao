import { describe, it, expect } from 'vitest'
import {
  mapEnvio, montarEstoqueFull, resumoEstoqueFull, filtrarEstoqueFull,
  validarEnvio, envioParaForm, lerLinhasColadas, localBrtParaIso, isoParaLocalBrt,
} from './estoqueFull.mapper'

const T0 = '2026-12-01T09:15:00.000Z'
const T1 = '2026-12-02T09:15:00.000Z'
const T2 = '2026-12-03T09:15:00.000Z'

const mov = (sku, branch_id, before, after, observed_at, kind = 'mudanca') => ({
  sku, branch_id, branch_name: null, type: 'AVAILABLE', before, after, delta: after - (before ?? 0), kind, observed_at,
})
const saldo = (sku, branch_id, quantity, read_at = T2) => ({ sku, branch_id, branch_name: null, type: 'AVAILABLE', quantity, read_at })
const pedido = (id, sku, qtd, purchased_at, status = 'approved') => ({
  order_id: id, status, purchased_at,
  payload: { deliveries: [{ status: 'approved', items: [{ info: { sku }, quantity: qtd, unit_price: { value: 1000, normalizer: 100 } }] }] },
})
const envio = (codigo, disponivel_em, itens) => mapEnvio({ id: codigo, codigo, cd_destino: 'CD 300', disponivel_em, full_envio_itens: itens })

describe('estoqueFull: conta do extrato', () => {
  it('inicial + abastecimento − vendas bate com o informado', () => {
    const r = montarEstoqueFull({
      movimentos: [mov('7980', 'cd300', null, 20, T0, 'inicial'), mov('7980', 'cd300', 20, 75, T2)],
      saldos: [saldo('7980', 'cd300', 75)],
      envios: [envio('258876', '2026-12-02T12:00:00.000Z', [{ sku: '7980', quantidade: 60, disponivel: 60 }])],
      pedidos: [pedido('p1', '7980', 3, '2026-12-01T15:00:00.000Z'), pedido('p2', '7980', 2, '2026-12-02T20:00:00.000Z'),
        pedido('p3', '7980', 9, '2026-12-02T21:00:00.000Z', 'cancelled')],
    })
    const l = r.linhas[0]
    expect(l).toMatchObject({ inicial: 20, enviado: 60, vendido: 5, esperado: 75, informado: 75, divergencia: 0 })
    expect(l.extrato.map((e) => e.tipo)).toEqual(['inicial', 'venda', 'envio', 'venda'])
  })

  it('abastecimento liberado antes do início é histórico (já está no saldo inicial)', () => {
    const r = montarEstoqueFull({
      movimentos: [mov('A', 'cd1', null, 10, T0, 'inicial')],
      saldos: [saldo('A', 'cd1', 10)],
      envios: [envio('1', '2026-11-19T17:36:00.000Z', [{ sku: 'A', quantidade: 10, disponivel: 10 }])],
      pedidos: [],
    })
    expect(r.linhas[0]).toMatchObject({ enviado: 0, esperado: 10, divergencia: 0 })
  })

  it('transferência provável entre CDs não mexe no total e desconta a venda da janela', () => {
    const r = montarEstoqueFull({
      movimentos: [mov('A', 'cd1', null, 10, T0, 'inicial'), mov('A', 'cd1', 10, 3, T1), mov('A', 'cd2', 0, 6, T1)],
      saldos: [saldo('A', 'cd1', 3), saldo('A', 'cd2', 6)],
      envios: [],
      pedidos: [pedido('p1', 'A', 1, '2026-12-01T18:00:00.000Z')],
    })
    expect(r.transferencias).toHaveLength(1)
    expect(r.transferencias[0]).toMatchObject({ quantidade: 6, origem: ['cd1'], destino: ['cd2'] })
    expect(r.linhas[0]).toMatchObject({ esperado: 9, informado: 9, divergencia: 0 })
  })

  it('entrada sem explicação vira ajuste e divergência positiva', () => {
    const r = montarEstoqueFull({
      movimentos: [mov('A', 'cd1', null, 10, T0, 'inicial'), mov('A', 'cd1', 10, 12, T1)],
      saldos: [saldo('A', 'cd1', 12)],
      envios: [],
      pedidos: [],
    })
    expect(r.linhas[0].divergencia).toBe(2)
    expect(r.linhas[0].extrato.at(-1)).toMatchObject({ tipo: 'ajuste', quantidade: 2 })
  })

  it('sem acesso a pedidos o esperado fica indisponível, nunca zero', () => {
    const r = montarEstoqueFull({
      movimentos: [mov('A', 'cd1', null, 10, T0, 'inicial')], saldos: [saldo('A', 'cd1', 10)], envios: [], pedidos: null,
    })
    expect(r.linhas[0].esperado).toBeNull()
    expect(r.linhas[0].divergencia).toBeNull()
    expect(r.linhas[0].motivo).toMatch(/pedidos/)
  })

  it('SKU só lançado em abastecimento aparece sem leitura e soma em andamento', () => {
    const e = envio('260430', null, [{ sku: '7246', titulo: 'Radio', quantidade: 13 }])
    const r = montarEstoqueFull({ movimentos: [], saldos: [], envios: [e], pedidos: [] })
    expect(r.linhas[0]).toMatchObject({ sku: '7246', acompanhado: false, emAndamento: 13, titulo: 'Radio', informado: null })
    const resumo = resumoEstoqueFull(r.linhas, [e], r.transferencias)
    expect(resumo).toMatchObject({ semLeitura: 1, emAndamento: 13, enviosEmAndamento: 1, unidadesFull: null })
    expect(filtrarEstoqueFull(r.linhas, { filtro: 'sem_leitura' })).toHaveLength(1)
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
