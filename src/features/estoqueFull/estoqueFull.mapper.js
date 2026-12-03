/**
 * Controle do estoque Full: regras puras.
 *
 * Fontes:
 *  - `stock_movements` / `stock_branches` (tipo AVAILABLE): o que a Magalu informa por CD a cada
 *    sync. A primeira leitura de cada SKU é o SALDO INICIAL do extrato;
 *  - `full_envios` + `full_envio_itens`: abastecimentos lançados pela equipe. Contam a partir de
 *    "Estoque disponível" (disponivel_em), com a quantidade DISPONÍVEL do item;
 *  - pedidos: unidades vendidas (cancelado não é venda), pela data da compra.
 *
 * Conta: esperado = inicial + disponibilizado − vendido; divergência = informado − esperado.
 * Tudo dentro da janela (início do acompanhamento, última leitura]. Ausência nunca vira zero:
 * item sem "disponível" ou venda sem quantidade deixam o esperado INDISPONÍVEL, com o motivo.
 *
 * Transferência entre CDs é PROVÁVEL: na mesma leitura um CD perde e outro ganha. Desconta as
 * vendas e os abastecimentos da janela para não chamar venda/chegada de transferência.
 */
import { itensDoPedido } from '../magalu/itens'
import { pedidoContaComoVenda, diaBrt } from '../magalu/vendas'

const ms = (iso) => (iso ? new Date(iso).getTime() : NaN)
const naJanela = (iso, desde, ate) => {
  const t = ms(iso)
  return Number.isFinite(t) && t > ms(desde) && t <= ms(ate)
}

export function nomeCd(branchId, branchName) {
  return branchName || branchId || 'CD não identificado'
}

/** Abastecimento normalizado + situação. */
export function mapEnvio(e) {
  const itens = (e.full_envio_itens ?? e.itens ?? []).map((i) => ({
    sku: String(i.sku),
    titulo: i.titulo ?? null,
    quantidade: Number(i.quantidade),
    divergencia: i.divergencia == null ? null : Number(i.divergencia),
    disponivel: i.disponivel == null ? null : Number(i.disponivel),
  }))
  const disponivel = !!e.disponivel_em
  const soma = (k) => (itens.some((i) => i[k] == null) ? null : itens.reduce((s, i) => s + i[k], 0))
  return {
    id: e.id,
    codigo: e.codigo,
    modalidade: e.modalidade ?? null,
    cdDestino: e.cd_destino ?? null,
    dataAbastecimento: e.data_abastecimento ?? null,
    chegadaCd: e.chegada_cd ?? null,
    disponivelEm: e.disponivel_em ?? null,
    observacao: e.observacao ?? null,
    itens,
    situacao: disponivel ? { label: 'Estoque disponível', tone: 'emerald' } : { label: 'Em andamento', tone: 'amber' },
    liberado: disponivel,
    totalDefinido: itens.reduce((s, i) => s + i.quantidade, 0),
    totalDisponivel: disponivel ? soma('disponivel') : null,
    totalDivergencia: soma('divergencia'),
  }
}

/** Vendas por SKU: [{ quando, unidades, pedido }] + contagem de itens sem quantidade. */
export function vendasPorSku(pedidos) {
  const mapa = new Map()
  for (const p of pedidos) {
    if (!pedidoContaComoVenda(p.status) || !p.purchased_at) continue
    for (const it of itensDoPedido(p.payload)) {
      if (!it.sku) continue
      const lista = mapa.get(it.sku) ?? []
      lista.push({ quando: p.purchased_at, unidades: it.quantidade, pedido: String(p.order_id ?? '') })
      mapa.set(it.sku, lista)
    }
  }
  return mapa
}

function somaVendas(vendas, desde, ate) {
  let unidades = 0
  let semQtd = 0
  for (const v of vendas) {
    if (!naJanela(v.quando, desde, ate)) continue
    if (v.unidades == null) semQtd++
    else unidades += v.unidades
  }
  return { unidades, semQtd }
}

function somaEnvios(envios, sku, desde, ate) {
  let unidades = 0
  let semDisponivel = 0
  const linhas = []
  for (const e of envios) {
    if (!e.liberado || !naJanela(e.disponivelEm, desde, ate)) continue
    for (const i of e.itens) {
      if (i.sku !== sku) continue
      if (i.disponivel == null) semDisponivel++
      else unidades += i.disponivel
      linhas.push({ envio: e, item: i })
    }
  }
  return { unidades, semDisponivel, linhas }
}

/**
 * Transferências prováveis e diferenças sem explicação, por leitura com mudança.
 * Janela de cada leitura: (leitura anterior com mudança ou início, esta leitura].
 */
export function analisarMudancas(movs, inicio, vendas, envios, sku) {
  const grupos = new Map()
  for (const m of movs) {
    if (m.kind !== 'mudanca') continue
    const g = grupos.get(m.observed_at) ?? []
    g.push(m)
    grupos.set(m.observed_at, g)
  }
  const ordem = [...grupos.keys()].sort((a, b) => ms(a) - ms(b))
  const transferencias = []
  const ajustes = []
  let anterior = inicio
  for (const quando of ordem) {
    const g = grupos.get(quando)
    const saiu = g.filter((m) => m.delta < 0)
    const entrou = g.filter((m) => m.delta > 0)
    const neg = saiu.reduce((s, m) => s - m.delta, 0)
    const pos = entrou.reduce((s, m) => s + m.delta, 0)
    const v = vendas ? somaVendas(vendas, anterior, quando) : null
    const e = somaEnvios(envios, sku, anterior, quando)
    const vendido = v ? v.unidades : 0
    const qtd = Math.min(Math.max(0, neg - vendido), Math.max(0, pos - e.unidades))
    if (qtd > 0) {
      transferencias.push({
        sku, quando, quantidade: qtd,
        origem: saiu.map((m) => nomeCd(m.branch_id, m.branch_name)),
        destino: entrou.map((m) => nomeCd(m.branch_id, m.branch_name)),
      })
    }
    // Só dá para dizer "sem explicação" com vendas e abastecimentos completos na janela.
    if (v && v.semQtd === 0 && e.semDisponivel === 0) {
      const diferenca = (pos - neg) - (e.unidades - vendido)
      if (diferenca !== 0) ajustes.push({ sku, quando, quantidade: diferenca })
    }
    anterior = quando
  }
  return { transferencias, ajustes }
}

/**
 * Monta o controle por SKU.
 * @param {object} p
 * @param {Array} p.movimentos stock_movements AVAILABLE
 * @param {Array} p.saldos stock_branches AVAILABLE
 * @param {Array} p.envios abastecimentos já passados por mapEnvio
 * @param {Array|null} p.pedidos pedidos (null = acesso não inclui pedidos)
 * @param {Map} p.titulos sku -> título do catálogo
 */
export function montarEstoqueFull({ movimentos, saldos, envios, pedidos, titulos = new Map() }) {
  const vendas = pedidos ? vendasPorSku(pedidos) : null
  const porSku = (lista) => {
    const m = new Map()
    for (const x of lista) m.set(String(x.sku), [...(m.get(String(x.sku)) ?? []), x])
    return m
  }
  const movsPorSku = porSku(movimentos)
  const saldosPorSku = porSku(saldos)
  const skus = new Set([...saldosPorSku.keys(), ...movsPorSku.keys()])
  for (const e of envios) for (const i of e.itens) skus.add(i.sku)

  const linhas = []
  const transferencias = []
  for (const sku of skus) {
    const movs = movsPorSku.get(sku) ?? []
    const sal = saldosPorSku.get(sku) ?? []
    const iniciais = movs.filter((m) => m.kind === 'inicial')
    const inicio = iniciais.length ? iniciais.map((m) => m.observed_at).sort((a, b) => ms(a) - ms(b))[0] : null
    const lidoEm = sal.length ? sal.map((s) => s.read_at).sort((a, b) => ms(b) - ms(a))[0] : null
    const informado = sal.length ? sal.reduce((s, x) => s + Number(x.quantity), 0) : null
    const porCd = sal
      .map((s) => ({ cd: nomeCd(s.branch_id, s.branch_name), quantidade: Number(s.quantity) }))
      .filter((c) => c.quantidade !== 0)
      .sort((a, b) => b.quantidade - a.quantidade)
    const emAndamento = envios
      .filter((e) => !e.liberado || (lidoEm && ms(e.disponivelEm) > ms(lidoEm)))
      .flatMap((e) => e.itens.filter((i) => i.sku === sku).map((i) => (e.liberado && i.disponivel != null ? i.disponivel : i.quantidade)))
      .reduce((s, q) => s + q, 0)
    const tituloEnvio = envios.flatMap((e) => e.itens).find((i) => i.sku === sku && i.titulo)?.titulo
    const base = { sku, titulo: titulos.get(sku) ?? tituloEnvio ?? null, informado, porCd, lidoEm, inicio, emAndamento }

    if (!inicio || !lidoEm) {
      linhas.push({ ...base, acompanhado: false, inicial: null, enviado: null, vendido: null, esperado: null, divergencia: null,
        motivo: 'Ainda sem leitura de estoque por CD: aparece depois da próxima sincronização de SKUs.', transferencias: [], extrato: [] })
      continue
    }

    const inicial = iniciais.reduce((s, m) => s + m.after, 0)
    const env = somaEnvios(envios, sku, inicio, lidoEm)
    const vend = vendas ? somaVendas(vendas.get(sku) ?? [], inicio, lidoEm) : null
    const { transferencias: tr, ajustes } = analisarMudancas(movs, inicio, vendas ? vendas.get(sku) ?? [] : null, envios, sku)
    transferencias.push(...tr)

    let motivo = null
    if (!vend) motivo = 'Seu acesso não inclui pedidos: sem as vendas não dá para calcular o esperado.'
    else if (vend.semQtd > 0) motivo = `${vend.semQtd} venda(s) sem quantidade legível no pedido.`
    else if (env.semDisponivel > 0) motivo = `${env.semDisponivel} item(ns) de abastecimento liberado sem a quantidade disponível.`
    const esperado = motivo ? null : inicial + env.unidades - vend.unidades
    const divergencia = esperado == null ? null : informado - esperado

    const extrato = [{ quando: inicio, tipo: 'inicial', quantidade: inicial, descricao: `Saldo inicial informado pela Magalu (${iniciais.map((m) => `${nomeCd(m.branch_id, m.branch_name)}: ${m.after}`).join(', ')})` }]
    for (const { envio, item } of env.linhas) {
      extrato.push({ quando: envio.disponivelEm, tipo: 'envio', quantidade: item.disponivel,
        descricao: `Abastecimento #${envio.codigo}${envio.cdDestino ? ` · ${envio.cdDestino}` : ''}${item.divergencia ? ` · ${item.divergencia} com divergência` : ''}` })
    }
    if (vendas) {
      const porDia = new Map()
      for (const v of vendas.get(sku) ?? []) {
        if (!naJanela(v.quando, inicio, lidoEm)) continue
        const dia = diaBrt(v.quando)
        const d = porDia.get(dia) ?? { quando: v.quando, unidades: 0, semQtd: 0, pedidos: new Set() }
        if (ms(v.quando) > ms(d.quando)) d.quando = v.quando
        if (v.unidades == null) d.semQtd++
        else d.unidades += v.unidades
        d.pedidos.add(v.pedido)
        porDia.set(dia, d)
      }
      for (const d of porDia.values()) {
        extrato.push({ quando: d.quando, tipo: 'venda', quantidade: d.semQtd ? null : -d.unidades,
          descricao: `Vendas do dia (${d.pedidos.size} pedido${d.pedidos.size > 1 ? 's' : ''})` })
      }
    }
    for (const t of tr) {
      extrato.push({ quando: t.quando, tipo: 'transferencia', quantidade: 0, unidades: t.quantidade,
        descricao: `Transferência provável: ${t.quantidade} un. de ${t.origem.join(', ')} para ${t.destino.join(', ')}` })
    }
    for (const a of ajustes) {
      extrato.push({ quando: a.quando, tipo: 'ajuste', quantidade: a.quantidade,
        descricao: a.quantidade > 0
          ? 'Entrada sem explicação (devolução que não chegou ao cliente, ajuste ou abastecimento não lançado)'
          : 'Saída sem explicação (avaria, extravio, ajuste da Magalu ou venda fora dos pedidos)' })
    }
    extrato.sort((a, b) => ms(a.quando) - ms(b.quando) || ORDEM_TIPO[a.tipo] - ORDEM_TIPO[b.tipo])

    linhas.push({ ...base, acompanhado: true, inicial, enviado: env.unidades, vendido: vend ? vend.unidades : null,
      esperado, divergencia, motivo, transferencias: tr, extrato })
  }
  linhas.sort((a, b) => Math.abs(b.divergencia ?? 0) - Math.abs(a.divergencia ?? 0) || (b.informado ?? -1) - (a.informado ?? -1) || a.sku.localeCompare(b.sku))
  transferencias.sort((a, b) => ms(b.quando) - ms(a.quando))
  return { linhas, transferencias }
}

const ORDEM_TIPO = { inicial: 0, envio: 1, venda: 2, transferencia: 3, ajuste: 4 }

export function resumoEstoqueFull(linhas, envios, transferencias, agora = new Date(), janelaDias = 30) {
  const acompanhados = linhas.filter((l) => l.acompanhado)
  const comSaldo = linhas.filter((l) => l.informado != null)
  const limite = agora.getTime() - janelaDias * 86_400_000
  return {
    skus: linhas.length,
    acompanhados: acompanhados.length,
    semLeitura: linhas.length - acompanhados.length,
    unidadesFull: comSaldo.length ? comSaldo.reduce((s, l) => s + l.informado, 0) : null,
    emAndamento: envios.filter((e) => !e.liberado).reduce((s, e) => s + e.totalDefinido, 0),
    enviosEmAndamento: envios.filter((e) => !e.liberado).length,
    comDivergencia: acompanhados.filter((l) => l.divergencia != null && l.divergencia !== 0).length,
    semCalculo: acompanhados.filter((l) => l.divergencia == null).length,
    transferidasJanela: transferencias.filter((t) => ms(t.quando) >= limite).reduce((s, t) => s + t.quantidade, 0),
    ultimaLeitura: comSaldo.map((l) => l.lidoEm).sort((a, b) => ms(b) - ms(a))[0] ?? null,
  }
}

export function filtrarEstoqueFull(linhas, { filtro = 'todos', busca = '' } = {}) {
  const q = busca.trim().toLowerCase()
  return linhas.filter((l) => {
    if (filtro === 'divergencia' && !(l.divergencia != null && l.divergencia !== 0)) return false
    if (filtro === 'transferidos' && l.transferencias.length === 0) return false
    if (filtro === 'sem_leitura' && l.acompanhado) return false
    if (!q) return true
    return l.sku.toLowerCase().includes(q) || (l.titulo ?? '').toLowerCase().includes(q)
  })
}

// --- Formulário de abastecimento ------------------------------------------------------

const FMT_LOCAL = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })

/** ISO -> "YYYY-MM-DDTHH:mm" no horário de Brasília (para input datetime-local). */
export function isoParaLocalBrt(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : FMT_LOCAL.format(d).replace(' ', 'T')
}

/** "YYYY-MM-DDTHH:mm" digitado em Brasília -> ISO (BRT = UTC−3, sem horário de verão). */
export function localBrtParaIso(v) {
  if (!v) return null
  const d = new Date(`${v}:00-03:00`)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

export function envioParaForm(envio) {
  if (!envio) {
    return { id: null, codigo: '', modalidade: 'Coleta Magalu', cd_destino: '', data_abastecimento: '', chegada_cd: '', disponivel_em: '', observacao: '', itens: [itemVazio()] }
  }
  return {
    id: envio.id,
    codigo: envio.codigo ?? '',
    modalidade: envio.modalidade ?? '',
    cd_destino: envio.cdDestino ?? '',
    data_abastecimento: envio.dataAbastecimento ?? '',
    chegada_cd: envio.chegadaCd ?? '',
    disponivel_em: isoParaLocalBrt(envio.disponivelEm),
    observacao: envio.observacao ?? '',
    itens: envio.itens.map((i) => ({
      sku: i.sku, titulo: i.titulo ?? '', quantidade: String(i.quantidade),
      divergencia: i.divergencia == null ? '' : String(i.divergencia),
      disponivel: i.disponivel == null ? '' : String(i.disponivel),
    })),
  }
}

export const itemVazio = () => ({ sku: '', titulo: '', quantidade: '', divergencia: '', disponivel: '' })

const inteiroOuVazio = (v) => {
  const s = String(v ?? '').trim()
  if (s === '' || s === '-' || s === '—') return { ok: true, valor: null }
  const n = Number(s.replace(/\./g, ''))
  return Number.isInteger(n) && n >= 0 ? { ok: true, valor: n } : { ok: false }
}

/**
 * Valida o formulário. Devolve { envio, itens } prontos para `salvar_envio_full`, ou { erro }.
 * Com "Estoque disponível" preenchido, item sem "Disponível" é erro: é a quantidade que entra
 * no saldo e não se presume igual à definida.
 */
export function validarEnvio(form) {
  if (!form.codigo.trim()) return { erro: 'Informe o ID/Senha do abastecimento.' }
  const disponivelEm = form.disponivel_em ? localBrtParaIso(form.disponivel_em) : null
  if (form.disponivel_em && !disponivelEm) return { erro: 'Data de "Estoque disponível" inválida.' }
  const itens = []
  const vistos = new Set()
  for (const [n, i] of form.itens.entries()) {
    const sku = i.sku.trim()
    if (!sku && !String(i.quantidade).trim()) continue
    const linha = `Item ${n + 1}`
    if (!sku) return { erro: `${linha}: informe o Cód. seller (SKU).` }
    if (vistos.has(sku)) return { erro: `SKU ${sku} repetido: junte as quantidades numa linha só.` }
    vistos.add(sku)
    const q = inteiroOuVazio(i.quantidade)
    if (!q.ok || !q.valor) return { erro: `${linha} (${sku}): quantidade definida precisa ser um número maior que zero.` }
    const dv = inteiroOuVazio(i.divergencia)
    if (!dv.ok) return { erro: `${linha} (${sku}): divergência inválida.` }
    const dp = inteiroOuVazio(i.disponivel)
    if (!dp.ok) return { erro: `${linha} (${sku}): disponível inválido.` }
    if (disponivelEm && dp.valor == null) return { erro: `${linha} (${sku}): com o estoque disponível, informe a quantidade "Disponível" do item.` }
    itens.push({ sku, titulo: i.titulo.trim() || null, quantidade: q.valor, divergencia: dv.valor, disponivel: dp.valor })
  }
  if (itens.length === 0) return { erro: 'Inclua pelo menos um item.' }
  return {
    envio: {
      id: form.id, codigo: form.codigo.trim(), modalidade: form.modalidade.trim() || null,
      cd_destino: form.cd_destino.trim() || null, data_abastecimento: form.data_abastecimento || null,
      chegada_cd: form.chegada_cd || null, disponivel_em: disponivelEm, observacao: form.observacao.trim() || null,
    },
    itens,
  }
}

/**
 * Linhas coladas. Aceita a tabela "Produtos" copiada da tela de abastecimento da Magalu
 * (Produto, Cód. seller, Nota Fiscal, Qtde. definida, Divergências, Em processamento,
 * Disponível) ou o formato curto "SKU  quantidade [divergência] [disponível]".
 * Separador: tab, ponto e vírgula ou 2+ espaços. Cabeçalho e linha TOTAL são ignorados.
 */
export function lerLinhasColadas(texto) {
  const itens = []
  const ignoradas = []
  for (const bruta of String(texto ?? '').split(/\r?\n/)) {
    const linha = bruta.trim()
    if (!linha) continue
    const c = linha.split(/\t|;|\s{2,}/).map((x) => x.trim())
    if (/^(produto|total)\b/i.test(c[0]) || /^c[óo]d/i.test(c[0])) continue
    let item
    if (c.length >= 7) item = { titulo: c[0], sku: c[1], quantidade: c[3], divergencia: c[4], disponivel: c[6] }
    else if (c.length >= 2) item = { titulo: '', sku: c[0], quantidade: c[1], divergencia: c[2] ?? '', disponivel: c[3] ?? '' }
    else { ignoradas.push(linha); continue }
    const limpar = (v) => (v === '-' || v === '—' ? '' : v)
    itens.push({ ...item, divergencia: limpar(item.divergencia), disponivel: limpar(item.disponivel) })
  }
  return { itens, ignoradas }
}
