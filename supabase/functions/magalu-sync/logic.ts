// Tradução PURA das respostas da API da Magalu para as linhas do espelho.
//
// Campos conferidos nas specs oficiais (orders.openapi.yaml e products.openapi.yaml,
// 21/10/2026). Valor ausente vira NULL, nunca zero. O objeto cru vai em `payload`, então
// dá para corrigir o mapeamento depois sem buscar de novo na Magalu.

type Obj = Record<string, unknown>

const ehObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v)

/** Primeiro valor presente entre caminhos "a.b.c". */
export function pegar(o: unknown, caminhos: string[]): unknown {
  for (const c of caminhos) {
    let atual: unknown = o
    for (const parte of c.split(".")) {
      if (!ehObj(atual)) { atual = undefined; break }
      atual = atual[parte]
    }
    if (atual !== undefined && atual !== null && atual !== "") return atual
  }
  return undefined
}

/**
 * Valor monetário em reais, ou null.
 * Número ou string: já em reais. Objeto da Magalu ({value|amount|total, normalizer}): o
 * valor inteiro dividido pelo normalizer. Sem normalizer o objeto é ILEGÍVEL (null): a doc
 * manda não presumir 100.
 */
export function dinheiro(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v.replace(",", "."))
    return Number.isFinite(n) ? n : null
  }
  if (ehObj(v)) {
    const bruto = dinheiro(v.value ?? v.amount ?? v.total)
    if (bruto === null) return null
    const norm = Number(v.normalizer)
    return Number.isFinite(norm) && norm > 0 ? bruto / norm : null
  }
  return null
}

export function inteiro(v: unknown): number | null {
  const n = typeof v === "string" ? Number(v) : v
  return typeof n === "number" && Number.isFinite(n) ? Math.trunc(n) : null
}

export function dataIso(v: unknown): string | null {
  if (typeof v !== "string" && typeof v !== "number") return null
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

const texto = (v: unknown): string | null => {
  const s = typeof v === "string" || typeof v === "number" ? String(v).trim() : ""
  return s || null
}

export type LinhaSku = {
  account_id: string; sku: string; title: string | null; status: string | null
  image_url: string | null; payload: Obj; synced_at: string
}

/**
 * Linha base do SKU (GET /seller/v1/portfolios/skus). A lista NÃO traz preço nem estoque:
 * eles vêm de /prices/{sku} e /stocks/{sku} e são gravados à parte (`precoDaResposta`,
 * `estoqueDaResposta`), para nunca apagar um valor conhecido com null.
 * null quando o item não tem SKU (não dá para gravar sem chave).
 */
export function mapSku(accountId: string, item: unknown, agora: string): LinhaSku | null {
  if (!ehObj(item)) return null
  const sku = texto(item.sku)
  if (!sku) return null
  const imagens = Array.isArray(item.images) ? item.images : []
  const primeira = imagens.find((i) => ehObj(i) && texto(i.reference))
  return {
    account_id: accountId,
    sku,
    title: texto(item.title),
    status: texto(item.status),
    image_url: primeira ? texto((primeira as Obj).reference) : null,
    payload: item,
    synced_at: agora,
  }
}

/** Canal Magalu de produção (doc: "Canais e escopos"). */
export const CANAL_MAGALU = "9fe0d853-732b-4e4a-a0b0-cff988ed043d"

/** Escolhe a linha do canal Magalu; com uma linha só, usa ela. */
function doCanal(linhas: Obj[]): Obj[] {
  const doMagalu = linhas.filter((l) => ehObj(l.channel) && (l.channel as Obj).id === CANAL_MAGALU)
  if (doMagalu.length) return doMagalu
  return linhas.length === 1 ? linhas : []
}

/** GET /prices/{sku} -> { price, list_price } em reais, ou null se ilegível. */
export function precoDaResposta(body: unknown): { price: number | null; list_price: number | null } | null {
  const linhas = ehObj(body) && Array.isArray(body.results) ? body.results.filter(ehObj) : []
  const l = doCanal(linhas)[0]
  if (!l) return null
  const norm = l.normalizer
  const price = dinheiro({ value: l.price, normalizer: norm })
  const list_price = dinheiro({ value: l.list_price, normalizer: norm })
  return price === null && list_price === null ? null : { price, list_price }
}

/**
 * GET /stocks/{sku} -> unidades AVAILABLE do canal Magalu (soma dos CDs), ou null.
 * RESERVED não é estoque vendável. Lista vazia é "não sabemos", não zero.
 */
export function estoqueDaResposta(body: unknown): number | null {
  const linhas = ehObj(body) && Array.isArray(body.results) ? body.results.filter(ehObj) : []
  const disponiveis = linhas.filter((l) => String(l.type ?? "").toUpperCase() === "AVAILABLE")
  const doMagalu = disponiveis.filter((l) => !ehObj(l.channel) || (l.channel as Obj).id === CANAL_MAGALU)
  if (!doMagalu.length) return null
  let total = 0
  for (const l of doMagalu) {
    const q = inteiro(l.quantity)
    if (q === null) return null
    total += q
  }
  return total
}

export type LinhaPedido = {
  account_id: string; order_id: string; status: string | null; purchased_at: string | null
  total_amount: number | null; items_count: number | null; payload: Obj; synced_at: string
}

const entregaCancelada = (d: unknown) => ehObj(d) && String(d.status ?? "").toLowerCase() === "cancelled"

/**
 * Total do pedido em reais. Pedido com entrega cancelada (cancelamento parcial) soma só as
 * entregas ativas; se alguma entrega ativa não tiver valor legível, o total é null.
 */
export function totalDoPedido(pedido: Obj): number | null {
  const entregas = Array.isArray(pedido.deliveries) ? pedido.deliveries : []
  const status = String(pedido.status ?? "").toLowerCase()
  if (status !== "cancelled" && entregas.some(entregaCancelada)) {
    let total = 0
    for (const d of entregas) {
      if (entregaCancelada(d)) continue
      const v = ehObj(d) ? dinheiro(d.amounts) : null
      if (v === null) return null
      total += v
    }
    return total
  }
  return dinheiro(pedido.amounts)
}

/** GET /seller/v1/orders: `id` é a chave; `code` é o número que o comprador vê. */
export function mapPedido(accountId: string, pedido: unknown, agora: string): LinhaPedido | null {
  if (!ehObj(pedido)) return null
  const id = texto(pedido.id) ?? texto(pedido.code)
  if (!id) return null
  const entregas = Array.isArray(pedido.deliveries) ? pedido.deliveries : null
  return {
    account_id: accountId,
    order_id: id,
    status: texto(pedido.status),
    purchased_at: dataIso(pedido.purchased_at ?? pedido.created_at),
    total_amount: totalDoPedido(pedido),
    items_count: entregas ? entregas.reduce((n, d) => n + (ehObj(d) && Array.isArray(d.items) ? d.items.length : 0), 0) : null,
    payload: pedido,
    synced_at: agora,
  }
}

/**
 * Só os pedidos que mudaram desde a última gravação, pelo `updated_at` da Magalu.
 * O sync roda a cada minuto e a API devolve os pedidos do dia todo: regravar os iguais
 * dispararia o Realtime (Vendas Hoje e o card do Hub) a cada rodada sem venda nova.
 * Pedido sem `updated_at`, ou que não estava gravado, é sempre gravado.
 */
export function pedidosMudados(linhas: LinhaPedido[], gravados: Map<string, string | null>): LinhaPedido[] {
  return linhas.filter((l) => {
    const novo = texto(l.payload.updated_at)
    if (!novo || !gravados.has(l.order_id)) return true
    return gravados.get(l.order_id) !== novo
  })
}

/**
 * Status de pedido que NÃO conta como venda. Doc: new (criado, pagamento não aprovado),
 * approved, cancelled (todas as entregas canceladas), finished. `new` fica fora: ainda não
 * é dinheiro, mesma régua do "pago" do Gestor ML.
 */
const NAO_VENDA = new Set(["new", "cancelled", "canceled", "cancelado", "unpaid", "not_paid", "nao_pago", "pending_payment"])

export function pedidoContaComoVenda(status: string | null): boolean {
  return !!status && !NAO_VENDA.has(status.toLowerCase())
}

export type LinhaTransacao = {
  account_id: string; order_code: string; identifier: string; order_date: string | null
  type: string; category: string | null; subcategory: string | null; value: number
  sku: string | null; quantity: number | null; entity_id: string | null; delivery_id: string | null
  status: string | null; description: string | null; batch_id: string | null
  transaction_at: string | null; synced_at: string
}

const TIPOS = new Set(["CREDIT", "DEBIT", "INFORMATIVE"])

/**
 * Um pedido da análise financeira (GET /seller/v1/financial-analysis/orders) → linhas de
 * transação. Valor em reais (value ÷ normalizer); sem normalizer ou tipo desconhecido a
 * transação é descartada e contada em `descartadas` (nunca vira zero).
 * O frete compartilhado vem SEM sku: resolvido pelo id do item (entity.id) nas outras
 * transações do mesmo pedido.
 */
export function mapTransacoes(accountId: string, pedido: unknown, agora: string): { linhas: LinhaTransacao[]; descartadas: number } {
  if (!ehObj(pedido)) return { linhas: [], descartadas: 0 }
  const extras = ehObj(pedido.extras) ? pedido.extras : {}
  const orderCode = texto(extras.order_code) ?? texto(pedido.external_id)
  const txs = Array.isArray(pedido.transactions) ? pedido.transactions.filter(ehObj) : []
  if (!orderCode) return { linhas: [], descartadas: txs.length }
  const orderDate = dataIso(extras.order_date ?? pedido.created_at)

  const skuDoItem = new Map<string, string>()
  for (const t of txs) {
    const ent = ehObj(t.entity) ? t.entity : null
    const sku = ent && ehObj(ent.extras) ? texto(ent.extras.sku) : null
    const id = ent ? texto(ent.id) : null
    if (id && sku) skuDoItem.set(id, sku)
  }

  const porId = new Map<string, LinhaTransacao>()
  let descartadas = 0
  for (const t of txs) {
    const tipo = String(t.type ?? "").toUpperCase()
    const valor = dinheiro({ value: t.value, normalizer: t.normalizer })
    const identifier = texto(t.identifier)
    if (!TIPOS.has(tipo) || valor === null || !identifier) { descartadas++; continue }
    const ent = ehObj(t.entity) ? t.entity : null
    const ex = ent && ehObj(ent.extras) ? ent.extras : {}
    const entityId = ent ? texto(ent.id) : null
    const ehItem = !ent || String(ent.type ?? "ITEM").toUpperCase() === "ITEM"
    porId.set(identifier, {
      account_id: accountId,
      order_code: orderCode,
      identifier,
      order_date: orderDate,
      type: tipo,
      category: texto(t.category),
      subcategory: texto(t.subcategory),
      value: Math.abs(valor),
      sku: texto(ex.sku) ?? (ehItem && entityId ? skuDoItem.get(entityId) ?? null : null),
      quantity: inteiro(ex.quantity),
      entity_id: entityId,
      delivery_id: texto(ex.delivery_id),
      status: texto(t.status),
      description: texto(t.description),
      batch_id: texto(t.batch_id),
      transaction_at: dataIso(t.transaction_at),
      synced_at: agora,
    })
  }
  return { linhas: [...porId.values()], descartadas }
}

/**
 * A API devolve o MESMO pedido em mais de um registro (versões da análise, medido em
 * 22/10/2026: mesmo order_code, ids e updated_at diferentes, transações iguais). Fica a
 * versão de `updated_at` mais recente de cada pedido.
 */
export function versaoMaisRecente(registros: unknown[]): unknown[] {
  const porPedido = new Map<string, Obj>()
  const sem: unknown[] = []
  for (const r of registros) {
    const code = ehObj(r) ? texto((ehObj(r.extras) ? r.extras : {}).order_code) ?? texto(r.external_id) : null
    if (!ehObj(r) || !code) { sem.push(r); continue }
    const atual = porPedido.get(code)
    const t = Date.parse(String(r.updated_at ?? ""))
    const tAtual = atual ? Date.parse(String(atual.updated_at ?? "")) : NaN
    if (!atual || !(tAtual > t)) porPedido.set(code, r)
  }
  return [...porPedido.values(), ...sem]
}

/**
 * Remove repetidas pela chave da tabela (pedido + identifier), ficando a ÚLTIMA. A mesma
 * página da API pode trazer o pedido mais de uma vez, e o upsert do Postgres recusa o lote
 * inteiro quando a chave se repete.
 */
export function semRepetidas(linhas: LinhaTransacao[]): LinhaTransacao[] {
  const m = new Map<string, LinhaTransacao>()
  for (const l of linhas) m.set(`${l.order_code}\u0000${l.identifier}`, l)
  return [...m.values()]
}

/**
 * Janelas de no máximo 15 dias (limite da API), da mais recente para a mais antiga,
 * cobrindo [agora − dias, agora].
 */
export function janelas15Dias(dias: number, agoraMs: number): { de: number; ate: number }[] {
  const PASSO = 15 * 86_400_000 - 1000
  const inicio = agoraMs - dias * 86_400_000
  const out: { de: number; ate: number }[] = []
  for (let ate = agoraMs; ate > inicio; ate -= PASSO) out.push({ de: Math.max(inicio, ate - PASSO), ate })
  return out
}

// ---------------------------------------------------------------------------------------
// Estoque por CD (controle do Full)
// ---------------------------------------------------------------------------------------

/** Tipos de saldo guardados por CD: AVAILABLE (vendável) e RESERVED (preso a pedido). */
const TIPOS_GUARDADOS = new Set(["AVAILABLE", "RESERVED"])

export type SaldoCd = { branch_id: string; branch_name: string | null; type: string; quantity: number }

/**
 * GET /stocks/{sku} -> saldo por CD (branch) e tipo, só do canal Magalu.
 * null quando não dá para saber (lista vazia ou quantidade ilegível): nesse caso o saldo
 * anterior fica como está, nunca vira zero. CD sem identificação fica com branch_id "".
 * Mesmo CD + tipo repetido soma.
 */
export function estoquePorCd(body: unknown): SaldoCd[] | null {
  const linhas = ehObj(body) && Array.isArray(body.results) ? body.results.filter(ehObj) : []
  const doMagalu = linhas.filter((l) =>
    TIPOS_GUARDADOS.has(String(l.type ?? "").toUpperCase()) &&
    (!ehObj(l.channel) || (l.channel as Obj).id === CANAL_MAGALU))
  if (!doMagalu.some((l) => String(l.type ?? "").toUpperCase() === "AVAILABLE")) return null
  const mapa = new Map<string, SaldoCd>()
  for (const l of doMagalu) {
    const q = inteiro(l.quantity)
    if (q === null) return null
    const branch = ehObj(l.branch) ? l.branch as Obj : {}
    const branch_id = texto(branch.id) ?? ""
    const type = String(l.type).toUpperCase()
    const chave = `${branch_id}|${type}`
    const atual = mapa.get(chave)
    if (atual) atual.quantity += q
    else mapa.set(chave, { branch_id, branch_name: texto(branch.name), type, quantity: q })
  }
  return [...mapa.values()]
}

export type LinhaSaldo = SaldoCd & { account_id: string; sku: string; read_at: string }
export type Movimento = {
  account_id: string; sku: string; branch_id: string; branch_name: string | null; type: string
  before: number | null; after: number; delta: number; kind: "inicial" | "mudanca"; observed_at: string
}

/**
 * Compara a leitura de agora com o último saldo guardado do SKU.
 * - SKU nunca lido: cada CD vira movimento "inicial" (ponto de partida do extrato);
 * - CD novo num SKU já acompanhado: mudança a partir de 0;
 * - CD que sumiu da resposta (com saldo antes): mudança para 0.
 * Devolve os saldos a gravar (todos, para marcar `read_at`) e só os movimentos com diferença.
 */
export function movimentosDeEstoque(
  accountId: string, sku: string, anterior: SaldoCd[], atual: SaldoCd[], quando: string,
): { saldos: LinhaSaldo[]; movimentos: Movimento[] } {
  const chave = (s: SaldoCd) => `${s.branch_id}|${s.type}`
  const antes = new Map(anterior.map((s) => [chave(s), s]))
  const agora = new Map(atual.map((s) => [chave(s), s]))
  for (const [k, s] of antes) {
    if (!agora.has(k) && s.quantity !== 0) agora.set(k, { ...s, quantity: 0 })
  }
  const primeiraVez = anterior.length === 0
  const saldos: LinhaSaldo[] = []
  const movimentos: Movimento[] = []
  for (const [k, s] of agora) {
    saldos.push({ ...s, account_id: accountId, sku, read_at: quando })
    const a = antes.get(k)
    const before = a ? a.quantity : (primeiraVez ? null : 0)
    if (before === s.quantity) continue
    movimentos.push({
      account_id: accountId, sku, branch_id: s.branch_id, branch_name: s.branch_name, type: s.type,
      before, after: s.quantity, delta: s.quantity - (before ?? 0),
      kind: primeiraVez ? "inicial" : "mudanca", observed_at: quando,
    })
  }
  return { saldos, movimentos }
}
