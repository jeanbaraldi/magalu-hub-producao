import { assertEquals } from "jsr:@std/assert@1"
import { dinheiro, estoqueDaResposta, estoquePorCd, movimentosDeEstoque, mapPedido, mapSku, pedidoContaComoVenda, pedidosMudados, precoDaResposta, CANAL_MAGALU, janelas15Dias, mapTransacoes, semRepetidas, versaoMaisRecente } from "./logic.ts"

const AGORA = "2026-10-21T12:00:00.000Z"
const brl = (centavos: number) => ({ total: centavos, normalizer: 100, currency: "BRL" })

Deno.test("dinheiro: número, string e objeto com normalizer", () => {
  assertEquals(dinheiro(12.5), 12.5)
  assertEquals(dinheiro("12,50"), 12.5)
  assertEquals(dinheiro({ value: 1290, normalizer: 100 }), 12.9)
  assertEquals(dinheiro({ total: 1290, normalizer: 1000 }), 1.29)
})

Deno.test("dinheiro: ilegível ou sem normalizer vira null, nunca zero", () => {
  assertEquals(dinheiro(undefined), null)
  assertEquals(dinheiro("abc"), null)
  assertEquals(dinheiro({ currency: "BRL" }), null)
  assertEquals(dinheiro({ amount: 7 }), null)
})

Deno.test("mapSku: formato da spec, sem preço/estoque na lista", () => {
  const item = { sku: "ABC", title: "Panela", status: "PUBLISHED", images: [{ reference: "https://img/1.jpg" }] }
  const linha = mapSku("t1", item, AGORA)!
  assertEquals(linha.sku, "ABC")
  assertEquals(linha.status, "PUBLISHED")
  assertEquals(linha.image_url, "https://img/1.jpg")
  assertEquals("price" in linha, false)
  assertEquals(linha.payload, item)
  assertEquals(mapSku("t1", { title: "x" }, AGORA), null)
})

Deno.test("precoDaResposta: canal Magalu e normalizer", () => {
  const body = { results: [
    { channel: { id: "outro" }, price: 100, list_price: 100, normalizer: 100 },
    { channel: { id: CANAL_MAGALU }, price: 9990, list_price: 12990, normalizer: 100 },
  ] }
  assertEquals(precoDaResposta(body), { price: 99.9, list_price: 129.9 })
  assertEquals(precoDaResposta({ results: [] }), null)
  assertEquals(precoDaResposta({ results: [{ channel: { id: "x" }, price: 1, normalizer: 100 }, { channel: { id: "y" }, price: 2, normalizer: 100 }] }), null)
})

Deno.test("estoqueDaResposta: soma AVAILABLE, ignora RESERVED, vazio é null", () => {
  const body = { results: [
    { channel: { id: CANAL_MAGALU }, type: "AVAILABLE", quantity: 3, branch: { id: "cd1" } },
    { channel: { id: CANAL_MAGALU }, type: "AVAILABLE", quantity: 2, branch: { id: "cd2" } },
    { channel: { id: CANAL_MAGALU }, type: "RESERVED", quantity: 9 },
  ] }
  assertEquals(estoqueDaResposta(body), 5)
  assertEquals(estoqueDaResposta({ results: [] }), null)
  assertEquals(estoqueDaResposta({ results: [{ type: "AVAILABLE", quantity: 0 }] }), 0)
})

Deno.test("mapPedido: centavos com normalizer e id como chave", () => {
  const p = mapPedido("t1", {
    id: "uuid-1", code: "LU-123", status: "approved", purchased_at: "2026-10-20T10:00:00+00:00",
    amounts: { total: 15990, normalizer: 100, currency: "BRL" },
    deliveries: [{ status: "approved", amounts: brl(15990), items: [{}, {}] }],
  }, AGORA)!
  assertEquals(p.order_id, "uuid-1")
  assertEquals(p.total_amount, 159.9)
  assertEquals(p.items_count, 2)
  assertEquals(p.purchased_at, "2026-10-20T10:00:00.000Z")
})

Deno.test("mapPedido: cancelamento parcial soma só as entregas ativas", () => {
  const base = { id: "u2", status: "finished", amounts: { total: 30000, normalizer: 100 } }
  const parcial = mapPedido("t1", { ...base, deliveries: [
    { status: "delivered", amounts: brl(10000), items: [{}] },
    { status: "cancelled", amounts: brl(20000), items: [{}] },
  ] }, AGORA)!
  assertEquals(parcial.total_amount, 100)
  const ilegivel = mapPedido("t1", { ...base, deliveries: [
    { status: "delivered", amounts: { total: 10000 } },
    { status: "cancelled", amounts: brl(20000) },
  ] }, AGORA)!
  assertEquals(ilegivel.total_amount, null)
})

Deno.test("pedidoContaComoVenda: new e cancelado não contam", () => {
  assertEquals(pedidoContaComoVenda("cancelled"), false)
  assertEquals(pedidoContaComoVenda("new"), false)
  assertEquals(pedidoContaComoVenda(null), false)
  assertEquals(pedidoContaComoVenda("approved"), true)
  assertEquals(pedidoContaComoVenda("finished"), true)
})

Deno.test("pedidosMudados: grava só pedido novo, mudado ou sem updated_at", () => {
  const ped = (id: string, updated_at?: string) => mapPedido("t1", { id, status: "approved", updated_at }, AGORA)!
  const linhas = [ped("igual", "2026-10-21T10:00:00+00:00"), ped("mudou", "2026-10-21T11:00:00+00:00"), ped("novo", "x"), ped("sem-data")]
  const gravados = new Map<string, string | null>([["igual", "2026-10-21T10:00:00+00:00"], ["mudou", "2026-10-21T10:00:00+00:00"], ["sem-data", null]])
  assertEquals(pedidosMudados(linhas, gravados).map((l) => l.order_id), ["mudou", "novo", "sem-data"])
})


Deno.test("mapTransacoes: valor em reais, sku do frete compartilhado pelo item", () => {
  const pedido = {
    extras: { order_code: "123", order_date: "2026-10-10T01:00:00Z" },
    transactions: [
      { type: "CREDIT", category: "SALE", subcategory: "PRODUCT", identifier: "sale_amount|it1|d1", value: 10000, normalizer: 100,
        entity: { id: "it1", type: "ITEM", extras: { sku: "A1", quantity: 2, delivery_id: "d1" } } },
      { type: "DEBIT", category: "SHIPPING_SHARE", subcategory: "FREIGHT", identifier: "shared_freight|it1|d1", value: 1273, normalizer: 100,
        entity: { id: "it1", type: "ITEM" } },
      { type: "DEBIT", category: "FEES", identifier: "sem_normalizer", value: 10 },
      { type: "DEBIT", category: "REFUND", subcategory: "ORDER", identifier: "refund_total|123", value: 500, normalizer: 100,
        entity: { id: "123", type: "ORDER" } },
    ],
  }
  const { linhas, descartadas } = mapTransacoes("L1", pedido, "agora")
  if (descartadas !== 1) throw new Error(`descartadas ${descartadas}`)
  const frete = linhas.find((l) => l.identifier.startsWith("shared_freight"))!
  if (frete.sku !== "A1" || frete.value !== 12.73) throw new Error(JSON.stringify(frete))
  const venda = linhas.find((l) => l.category === "SALE")!
  if (venda.quantity !== 2 || venda.value !== 100) throw new Error(JSON.stringify(venda))
  const reembolso = linhas.find((l) => l.category === "REFUND")!
  if (reembolso.sku !== null) throw new Error("reembolso do pedido não tem sku")
})

Deno.test("janelas15Dias cobre o período sem passar de 15 dias", () => {
  const agora = Date.parse("2026-10-22T00:00:00Z")
  const js = janelas15Dias(60, agora)
  if (js[0].ate !== agora) throw new Error("começa no agora")
  if (js[js.length - 1].de !== agora - 60 * 86_400_000) throw new Error("termina no início")
  for (const j of js) if (j.ate - j.de >= 15 * 86_400_000) throw new Error("janela grande demais")
})

Deno.test("semRepetidas fica com a última linha da mesma chave", () => {
  const base = { order_code: "1", identifier: "x" } as any
  const r = semRepetidas([{ ...base, value: 1 }, { ...base, value: 2 }, { order_code: "2", identifier: "x", value: 3 } as any])
  if (r.length !== 2 || r[0].value !== 2) throw new Error(JSON.stringify(r))
})

Deno.test("versaoMaisRecente: um registro por pedido, o de updated_at mais novo", () => {
  const r = versaoMaisRecente([
    { id: "a", extras: { order_code: "1" }, updated_at: "2026-10-14T00:00:00Z" },
    { id: "b", extras: { order_code: "1" }, updated_at: "2026-10-12T00:00:00Z" },
    { id: "c", extras: { order_code: "2" }, updated_at: "2026-10-12T00:00:00Z" },
  ]) as any[]
  if (r.length !== 2 || r.find((x) => x.extras.order_code === "1").id !== "a") throw new Error(JSON.stringify(r))
})

Deno.test("estoquePorCd: separa CD e tipo, só canal Magalu, vazio é null", () => {
  const body = { results: [
    { channel: { id: CANAL_MAGALU }, type: "AVAILABLE", quantity: 3, branch: { id: "cd1" } },
    { channel: { id: CANAL_MAGALU }, type: "AVAILABLE", quantity: 2, branch: { id: "cd2", name: "CD 300" } },
    { channel: { id: CANAL_MAGALU }, type: "RESERVED", quantity: 1, branch: { id: "cd1" } },
    { channel: { id: "outro" }, type: "AVAILABLE", quantity: 50, branch: { id: "cd1" } },
  ] }
  assertEquals(estoquePorCd(body), [
    { branch_id: "cd1", branch_name: null, type: "AVAILABLE", quantity: 3 },
    { branch_id: "cd2", branch_name: "CD 300", type: "AVAILABLE", quantity: 2 },
    { branch_id: "cd1", branch_name: null, type: "RESERVED", quantity: 1 },
  ])
  assertEquals(estoquePorCd({ results: [] }), null)
  assertEquals(estoquePorCd({ results: [{ type: "AVAILABLE", quantity: "x" }] }), null)
})

Deno.test("movimentosDeEstoque: inicial, transferência e CD que some", () => {
  const S = (branch_id: string, quantity: number) => ({ branch_id, branch_name: null, type: "AVAILABLE", quantity })
  const ini = movimentosDeEstoque("t1", "A", [], [S("cd1", 10)], AGORA)
  assertEquals(ini.movimentos.map((m) => [m.kind, m.before, m.after]), [["inicial", null, 10]])

  const igual = movimentosDeEstoque("t1", "A", [S("cd1", 10)], [S("cd1", 10)], AGORA)
  assertEquals(igual.movimentos.length, 0)
  assertEquals(igual.saldos.length, 1)

  const transf = movimentosDeEstoque("t1", "A", [S("cd1", 10)], [S("cd1", 6), S("cd2", 4)], AGORA)
  assertEquals(transf.movimentos.map((m) => [m.branch_id, m.kind, m.delta]), [["cd1", "mudanca", -4], ["cd2", "mudanca", 4]])

  const sumiu = movimentosDeEstoque("t1", "A", [S("cd1", 6), S("cd2", 4)], [S("cd2", 10)], AGORA)
  assertEquals(sumiu.movimentos.map((m) => [m.branch_id, m.after, m.delta]).sort(), [["cd1", 0, -6], ["cd2", 10, 6]])
})
