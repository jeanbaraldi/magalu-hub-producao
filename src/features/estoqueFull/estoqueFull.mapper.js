/**
 * Controle do estoque Full: regras puras.
 *
 * Fontes (medidas em 03/12/2026):
 *  - FOTOS (`full_fotos` + `full_foto_itens`): a planilha "Estoque" do painel de Fulfillment,
 *    subida pela equipe. Saldo no Full = "À venda" + "Bloqueado". "Em trânsito" e "Programado"
 *    aparecem à parte. O estoque da API (/portfolios/stocks) é o PRÓPRIO do seller: não entra aqui;
 *  - ABASTECIMENTOS (`full_envios` + itens): lançados pela equipe; contam a partir de "Estoque
 *    disponível", pela quantidade DISPONÍVEL do item;
 *  - PEDIDOS: só as entregas que saíram do Full (`shipping.provider.extras.is_fulfillment` ou
 *    `logistic_network.id = fulfillment`), com o CD em `branch.external_id`. Entrega cancelada
 *    não é venda; cancelada DEPOIS de despachada é RETORNO ao CD (a unidade volta ao Full).
 *    Devolução de pedido entregue vai para o seller: continua sendo saída do Full.
 *
 * Conta por SKU, entre a 1ª e a última foto em que ele aparece:
 *   esperado = saldo da 1ª foto + disponibilizado nos abastecimentos − vendas do Full
 *   divergência = saldo da última foto − esperado
 * Entre cada par de fotos, o que a variação real não explica vira "sem explicação" no extrato.
 * Ausência nunca vira zero: venda sem quantidade ou item liberado sem "Disponível" deixam o
 * esperado INDISPONÍVEL, com o motivo.
 */
import { pedidoContaComoVenda, diaBrt } from '../magalu/vendas'

const ms = (iso) => (iso ? new Date(iso).getTime() : NaN)
const DIA = 86_400_000
const naJanela = (iso, desde, ate) => {
  const t = ms(iso)
  return Number.isFinite(t) && t > ms(desde) && t <= ms(ate)
}

export const nomeCd = (cd) => (cd ? `CD ${cd}` : 'CD não informado')

/** "CD 300", "300", "cd300 - Louveira" -> "300" (primeiro número). */
export const cdDoTexto = (t) => /\d+/.exec(String(t ?? ''))?.[0] ?? null

// --- Planilha do painel ------------------------------------------------------------------

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()

const COLUNAS = {
  lidoEm: 'ultima atualizacao',
  sku: 'codigo referencia do produto',
  codigoMagalu: 'codigo magalu do produto',
  titulo: 'descricao do produto',
  programado: 'programado',
  venda30d: 'venda ultimos 30 dias',
  aVenda: 'a venda',
  bloqueado: 'bloqueado',
  emTransito: 'em transito',
}
const OBRIGATORIAS = ['sku', 'aVenda', 'bloqueado']

/** "03/12/2026 12:47:33" (Brasília) -> ISO. Também aceita ISO e número de série do Excel. */
export function dataDaPlanilha(v) {
  const s = String(v ?? '').trim()
  const m = /^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(s)
  if (m) {
    const d = new Date(`${m[3]}-${m[2]}-${m[1]}T${m[4] ?? '00'}:${m[5] ?? '00'}:${m[6] ?? '00'}-03:00`)
    return Number.isNaN(d.getTime()) ? null : d.toISOString()
  }
  if (/^\d+(\.\d+)?$/.test(s)) {
    // Série do Excel (dias desde 30/12/1899), gravada no horário de Brasília.
    const d = new Date(Math.round((Number(s) - 25569) * DIA) + 3 * 3_600_000)
    return Number.isNaN(d.getTime()) ? null : d.toISOString()
  }
  const d = s ? new Date(s) : null
  return d && !Number.isNaN(d.getTime()) && /\d{4}-\d{2}-\d{2}/.test(s) ? d.toISOString() : null
}

const inteiroPlanilha = (v) => {
  const s = String(v ?? '').trim()
  if (s === '' || s === '-' || s === '—') return null
  const n = Number(s.replace(/\./g, '').replace(',', '.'))
  return Number.isInteger(n) && n >= 0 ? n : NaN
}

/**
 * Linhas da planilha "Estoque" do Fulfillment -> { lidoEm, itens } ou { erro }.
 * Linha com SKU mas sem "À venda"/"Bloqueado" legível é recusada (não vira zero).
 */
export function lerPlanilhaFull(linhas) {
  const iCab = linhas.findIndex((l) => l.some((c) => norm(c) === COLUNAS.sku))
  if (iCab < 0) return { erro: 'Não achei a coluna "Código referência do produto". Use a planilha de Estoque do Fulfillment da Magalu.' }
  const cab = linhas[iCab].map(norm)
  const idx = Object.fromEntries(Object.entries(COLUNAS).map(([k, nome]) => [k, cab.indexOf(nome)]))
  const faltam = OBRIGATORIAS.filter((k) => idx[k] < 0).map((k) => `"${COLUNAS[k]}"`)
  if (faltam.length) return { erro: `A planilha não tem a(s) coluna(s) ${faltam.join(', ')}.` }

  const itens = []
  const vistos = new Set()
  const datas = new Set()
  const recusadas = []
  for (const l of linhas.slice(iCab + 1)) {
    const cel = (k) => (idx[k] >= 0 ? l[idx[k]] ?? '' : '')
    const sku = String(cel('sku')).trim()
    if (!sku) continue
    if (vistos.has(sku)) return { erro: `SKU ${sku} aparece duas vezes na planilha.` }
    vistos.add(sku)
    const aVenda = inteiroPlanilha(cel('aVenda'))
    const bloqueado = inteiroPlanilha(cel('bloqueado'))
    if (aVenda == null || bloqueado == null || Number.isNaN(aVenda) || Number.isNaN(bloqueado)) { recusadas.push(sku); continue }
    const opcional = (k) => { const n = inteiroPlanilha(cel(k)); return Number.isNaN(n) ? null : n }
    if (idx.lidoEm >= 0 && cel('lidoEm')) datas.add(cel('lidoEm'))
    itens.push({
      sku,
      codigo_magalu: String(cel('codigoMagalu')).trim() || null,
      titulo: String(cel('titulo')).trim() || null,
      a_venda: aVenda,
      bloqueado,
      em_transito: opcional('emTransito'),
      programado: opcional('programado'),
      venda_30d: opcional('venda30d'),
    })
  }
  if (recusadas.length) return { erro: `"À venda"/"Bloqueado" ilegível nos SKUs ${recusadas.slice(0, 5).join(', ')}${recusadas.length > 5 ? '…' : ''}.` }
  if (!itens.length) return { erro: 'A planilha não tem nenhum SKU.' }
  const lidas = [...datas].map(dataDaPlanilha)
  if (!lidas.length || lidas.some((d) => !d)) return { erro: 'Não consegui ler a "Última atualização" da planilha.' }
  const lidoEm = lidas.sort((a, b) => ms(b) - ms(a))[0]
  return { lidoEm, itens }
}

/**
 * A planilha é da loja selecionada? Compara os SKUs com o catálogo da loja. Menos da metade no
 * catálogo = provavelmente planilha de outra loja (medido em 14/12/2026: a planilha de uma loja
 * foi subida nas duas). O catálogo pode estar incompleto, por isso pede confirmação, não recusa.
 */
export function conferirLojaDaPlanilha(itens, catalogo) {
  const total = itens.length
  const naLoja = itens.filter((i) => catalogo.has(String(i.sku))).length
  const suspeita = catalogo.size > 0 && total > 0 && naLoja / total < 0.5
  return { total, naLoja, suspeita }
}

/**
 * Desde quando o campo (bloqueado, emTransito) está > 0 nas planilhas do SKU, sem interrupção até a
 * última. `{ quando, primeiraPlanilha }`: com primeiraPlanilha, já estava assim na 1ª planilha
 * (pode ser de antes). null se a última planilha não tem nada nesse campo.
 */
export function desdeQuando(serie, campo) {
  let i = serie.length - 1
  if (i < 0 || !(serie[i][campo] > 0)) return null
  while (i > 0 && serie[i - 1][campo] > 0) i--
  return { quando: serie[i].lidoEm, primeiraPlanilha: i === 0 }
}

/** Foto do banco -> { id, lidoEm, arquivo, itens } (itens com saldo = à venda + bloqueado + em trânsito).
 * "Em trânsito" na planilha é transferência entre CDs do Full (confirmado pelo dono em 14/12/2026):
 * a unidade saiu do "À venda" de um CD e ainda não entrou no do outro, mas segue no Full. Sem contar,
 * cada transferência viraria uma falta falsa até chegar. Célula vazia = nada em trânsito. */
export function mapFoto(f) {
  return {
    id: f.id,
    lidoEm: f.lido_em,
    arquivo: f.arquivo ?? null,
    itens: (f.full_foto_itens ?? []).map((i) => ({
      sku: String(i.sku),
      codigoMagalu: i.codigo_magalu ?? null,
      titulo: i.titulo ?? null,
      aVenda: Number(i.a_venda),
      bloqueado: Number(i.bloqueado),
      emTransito: i.em_transito == null ? null : Number(i.em_transito),
      programado: i.programado == null ? null : Number(i.programado),
      venda30d: i.venda_30d == null ? null : Number(i.venda_30d),
      saldo: Number(i.a_venda) + Number(i.bloqueado) + (i.em_transito == null ? 0 : Number(i.em_transito)),
    })),
  }
}

// --- Abastecimentos ---------------------------------------------------------------------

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
    cd: cdDoTexto(e.cd_destino),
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

// --- Pedidos: o que saiu do Full ----------------------------------------------------------

const ehObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v)

/** Entrega que saiu de um CD da Magalu (Full). */
export function entregaDoFull(d) {
  const s = d?.shipping
  return s?.provider?.extras?.is_fulfillment === true || s?.logistic_network?.id === 'fulfillment'
}

/**
 * Pedidos -> saídas do Full por SKU.
 *  vendas:   entregas do Full ativas, pela data da compra;
 *  retornos: entregas do Full canceladas depois de despachadas (voltam ao CD);
 * Entrega cancelada antes de sair não aparece (a unidade nem saiu). Pedido `new` (pagamento
 * não aprovado) não é venda.
 */
export function saidasDoFull(pedidos) {
  const vendas = []
  const retornos = []
  for (const p of pedidos ?? []) {
    const entregas = Array.isArray(p.payload?.deliveries) ? p.payload.deliveries : []
    const pedido = String(p.payload?.code ?? p.order_id ?? '')
    const pedidoCancelado = String(p.status ?? '').toLowerCase() === 'cancelled'
    for (const d of entregas) {
      if (!ehObj(d) || !entregaDoFull(d)) continue
      const cd = d.branch?.external_id != null ? String(d.branch.external_id) : null
      const cancelada = pedidoCancelado || String(d.status ?? '').toLowerCase() === 'cancelled'
      const devolucoes = Array.isArray(d.returns) ? d.returns : []
      const despachada = !!d.shipping?.shipped_at || devolucoes.length > 0
      let destino = null
      let quando = p.purchased_at
      if (cancelada) {
        if (!despachada) continue
        destino = retornos
        quando = devolucoes.map((r) => r?.date).filter(Boolean).sort().at(-1) ?? p.purchased_at
      } else if (pedidoContaComoVenda(p.status)) {
        destino = vendas
      } else continue
      if (!quando) continue
      for (const it of Array.isArray(d.items) ? d.items : []) {
        const sku = it?.info?.sku != null ? String(it.info.sku).trim() : ''
        if (!sku) continue
        const q = Number(it.quantity)
        destino.push({ sku, quando, compraEm: p.purchased_at, unidades: Number.isInteger(q) && q > 0 ? q : null, cd, pedido })
      }
    }
  }
  return { vendas, retornos }
}

function somar(lista, desde, ate) {
  let unidades = 0
  let semQtd = 0
  const itens = []
  for (const v of lista) {
    if (!naJanela(v.quando, desde, ate)) continue
    itens.push(v)
    if (v.unidades == null) semQtd++
    else unidades += v.unidades
  }
  return { unidades, semQtd, itens }
}

const agrupar = (lista, chave) => {
  const m = new Map()
  for (const x of lista) {
    const k = chave(x)
    m.set(k, [...(m.get(k) ?? []), x])
  }
  return m
}

// --- Conta por SKU ------------------------------------------------------------------------

/**
 * @param {object} p
 * @param {Array} p.fotos fotos já passadas por mapFoto
 * @param {Array} p.envios abastecimentos já passados por mapEnvio
 * @param {Array|null} p.pedidos pedidos (null = acesso não inclui pedidos)
 * @param {Map} [p.titulos] sku -> título do catálogo
 * @param {Date} [p.agora]
 */
export function montarEstoqueFull({ fotos, envios, pedidos, titulos = new Map(), agora = new Date() }) {
  const ordenadas = [...fotos].sort((a, b) => ms(a.lidoEm) - ms(b.lidoEm))
  const ultimaGeral = ordenadas.at(-1) ?? null
  const saidas = pedidos ? saidasDoFull(pedidos) : null
  const vendasSku = saidas ? agrupar(saidas.vendas, (v) => v.sku) : null
  const retornosSku = saidas ? agrupar(saidas.retornos, (v) => v.sku) : new Map()
  const desde30 = new Date(agora.getTime() - 30 * DIA).toISOString()
  const agoraIso = agora.toISOString()

  const series = new Map()
  for (const f of ordenadas) {
    for (const i of f.itens) series.set(i.sku, [...(series.get(i.sku) ?? []), { ...i, lidoEm: f.lidoEm, fotoId: f.id }])
  }
  const skus = new Set(series.keys())
  for (const e of envios) if (!e.liberado) for (const i of e.itens) skus.add(i.sku)

  const linhas = []
  for (const sku of skus) {
    const serie = series.get(sku) ?? []
    const base = serie[0] ?? null
    const ultima = serie.at(-1) ?? null
    const vendas = vendasSku?.get(sku) ?? []
    const retornos = retornosSku.get(sku) ?? []
    const enviosSku = envios.filter((e) => e.itens.some((i) => i.sku === sku))
    const emAndamento = enviosSku
      .filter((e) => !e.liberado || (ultima && ms(e.disponivelEm) > ms(ultima.lidoEm)))
      .flatMap((e) => e.itens.filter((i) => i.sku === sku).map((i) => (e.liberado && i.disponivel != null ? i.disponivel : i.quantidade)))
      .reduce((s, q) => s + q, 0)

    // Por CD, últimos 30 dias: de onde saíram as vendas. CD que vende sem ter recebido
    // abastecimento lançado deste SKU recebeu por transferência da Magalu.
    const cdsAbastecidos = new Set(enviosSku.map((e) => e.cd).filter(Boolean))
    const v30 = somar(vendas, desde30, agoraIso)
    const porCd = [...agrupar(v30.itens, (v) => v.cd ?? '').entries()]
      .map(([cd, l]) => ({ cd: cd || null, unidades: l.reduce((s, v) => s + (v.unidades ?? 0), 0),
        transferido: cdsAbastecidos.size > 0 && !!cd && !cdsAbastecidos.has(cd) }))
      .sort((a, b) => b.unidades - a.unidades)
    const retornos30 = somar(retornos, desde30, agoraIso)

    const ultimoLiberado = enviosSku.filter((e) => e.liberado)
      .sort((a, b) => ms(b.disponivelEm) - ms(a.disponivelEm))[0] ?? null
    const itemUltimo = ultimoLiberado?.itens.find((i) => i.sku === sku) ?? null
    const linha = {
      sku,
      ultimoAbastecimento: ultimoLiberado
        ? { quando: ultimoLiberado.disponivelEm, quantidade: itemUltimo?.disponivel ?? null, codigo: ultimoLiberado.codigo, cd: ultimoLiberado.cd }
        : null,
      corrido: null,
      alerta: null,
      titulo: titulos.get(sku) ?? ultima?.titulo ?? enviosSku.flatMap((e) => e.itens).find((i) => i.sku === sku && i.titulo)?.titulo ?? null,
      codigoMagalu: ultima?.codigoMagalu ?? null,
      fotos: serie.length,
      inicio: base?.lidoEm ?? null,
      lidoEm: ultima?.lidoEm ?? null,
      naUltimaFoto: !!ultima && ultima.fotoId === ultimaGeral?.id,
      informado: ultima?.saldo ?? null,
      aVenda: ultima?.aVenda ?? null,
      bloqueado: ultima?.bloqueado ?? null,
      emTransito: ultima?.emTransito ?? null,
      // Para cobrar a Magalu: desde qual planilha a quantidade está > 0 sem interrupção.
      bloqueadoDesde: desdeQuando(serie, 'bloqueado'),
      transitoDesde: desdeQuando(serie, 'emTransito'),
      venda30dMagalu: ultima?.venda30d ?? null,
      vendido30d: saidas ? (v30.semQtd ? null : v30.unidades) : null,
      emRetorno30d: saidas ? retornos30.unidades : null,
      porCd,
      emAndamento,
      inicial: base?.saldo ?? null,
      enviado: null, vendido: null, esperado: null, divergencia: null, motivo: null, extrato: [],
    }

    if (!base) {
      linha.motivo = 'Ainda não aparece na planilha do Full: entra na conta quando aparecer numa foto.'
      linhas.push(finalizar(linha))
      continue
    }

    const env = somaEnvios(envios, sku, base.lidoEm, ultima.lidoEm)
    const vend = saidas ? somar(vendas, base.lidoEm, ultima.lidoEm) : null
    const ret = somar(retornos, base.lidoEm, ultima.lidoEm)
    linha.enviado = env.unidades
    linha.vendido = vend && !vend.semQtd ? vend.unidades : null

    if (!saidas) linha.motivo = 'Seu acesso não inclui pedidos: sem as vendas não dá para calcular o esperado.'
    else if (vend.semQtd > 0) linha.motivo = `${vend.semQtd} venda(s) sem quantidade legível no pedido.`
    else if (env.semDisponivel > 0) linha.motivo = `${env.semDisponivel} item(ns) de abastecimento liberado sem a quantidade "Disponível".`
    else if (serie.length < 2) linha.motivo = 'Só uma foto até agora: a conta começa a partir da próxima planilha.'
    if (!linha.motivo) {
      linha.esperado = base.saldo + env.unidades - vend.unidades
      linha.divergencia = ultima.saldo - linha.esperado
      // Saldo corrido, como a equipe confere: a SOBRA calculada antes do último abastecimento
      // (nunca o número da Magalu: perda antiga não some) + o que chegou − vendas depois dele.
      const ult = env.linhas.filter((x) => x.item.disponivel != null)
        .sort((a, b) => ms(b.envio.disponivelEm) - ms(a.envio.disponivelEm))[0]
      if (ult) {
        const corte = ult.envio.disponivelEm
        const enviosAte = somaEnvios(envios, sku, base.lidoEm, corte).unidades
        const vendidoAte = somar(vendas, base.lidoEm, corte).unidades
        linha.corrido = {
          tinha: base.saldo + enviosAte - ult.item.disponivel - vendidoAte,
          entrou: ult.item.disponivel,
          outrosEnvios: env.unidades - enviosAte,
          vendido: vend.unidades - vendidoAte,
          desde: corte,
        }
      } else {
        linha.corrido = { tinha: base.saldo, entrou: 0, outrosEnvios: 0, vendido: vend.unidades, desde: base.lidoEm }
      }
      if (linha.esperado < 0) linha.alerta = 'Vendeu mais do que a conta tinha: falta lançar algum abastecimento?'
    }

    // Extrato: fotos, abastecimentos, vendas por dia, retornos e o que não se explica entre fotos.
    const extrato = serie.map((f, i) => ({
      quando: f.lidoEm, tipo: 'foto', quantidade: f.saldo,
      descricao: `${i === 0 ? 'Primeira foto' : 'Foto'} da planilha: ${f.aVenda} à venda${f.bloqueado ? ` + ${f.bloqueado} bloqueado` : ''}${f.emTransito ? ` + ${f.emTransito} em transferência entre CDs` : ''}`,
    }))
    for (const { envio, item } of env.linhas) {
      extrato.push({ quando: envio.disponivelEm, tipo: 'envio', quantidade: item.disponivel,
        descricao: `Abastecimento #${envio.codigo}${envio.cd ? ` · ${nomeCd(envio.cd)}` : ''}${item.divergencia ? ` · ${item.divergencia} com divergência` : ''}` })
    }
    if (vend) {
      const porDia = agrupar(vend.itens, (v) => diaBrt(v.quando))
      for (const lista of porDia.values()) {
        const semQtd = lista.some((v) => v.unidades == null)
        const cds = [...new Set(lista.map((v) => nomeCd(v.cd)))].join(', ')
        extrato.push({ quando: lista.map((v) => v.quando).sort().at(-1), tipo: 'venda',
          quantidade: semQtd ? null : -lista.reduce((s, v) => s + v.unidades, 0),
          descricao: `Vendas do dia (${new Set(lista.map((v) => v.pedido)).size} pedido(s)) · ${cds}` })
      }
    }
    for (const r of ret.itens) {
      extrato.push({ quando: r.quando, tipo: 'retorno', quantidade: r.unidades, neutro: true,
        descricao: `Pedido ${r.pedido} cancelado depois de despachado: volta para ${nomeCd(r.cd)} (não conta como venda)` })
    }
    if (saidas && !vend.semQtd && !env.semDisponivel) {
      for (let i = 1; i < serie.length; i++) {
        const a = serie[i - 1]
        const b = serie[i]
        const e = somaEnvios(envios, sku, a.lidoEm, b.lidoEm).unidades
        const v = somar(vendas, a.lidoEm, b.lidoEm).unidades
        const diferenca = (b.saldo - a.saldo) - (e - v)
        if (diferenca === 0) continue
        const r = somar(retornos, a.lidoEm, b.lidoEm).unidades
        extrato.push({ quando: b.lidoEm, tipo: 'ajuste', quantidade: diferenca,
          descricao: diferenca > 0
            ? `Entrada sem explicação${r ? ` (pode ser retorno ao CD: ${r} un. no período)` : ' (retorno ao CD, ajuste ou abastecimento não lançado)'}`
            : 'Saída sem explicação (avaria, extravio, ajuste da Magalu ou retorno ainda não recebido)' })
      }
    }
    extrato.sort((a, b) => ms(a.quando) - ms(b.quando) || ORDEM_TIPO[a.tipo] - ORDEM_TIPO[b.tipo])
    linha.extrato = extrato
    linhas.push(finalizar(linha))
  }
  linhas.sort((a, b) => Math.abs(b.divergencia ?? 0) - Math.abs(a.divergencia ?? 0)
    || (b.informado ?? -1) - (a.informado ?? -1) || a.sku.localeCompare(b.sku))
  return { linhas, ultimaFoto: ultimaGeral?.lidoEm ?? null, totalFotos: ordenadas.length }
}

const ORDEM_TIPO = { envio: 0, venda: 1, retorno: 2, ajuste: 3, foto: 4 }

/** SKU parado: sem saldo, sem envio a caminho, sem venda recente e sem diferença. */
function finalizar(l) {
  l.parado = (l.informado ?? 0) === 0 && !l.emTransito && l.emAndamento === 0 && !l.vendido30d && !l.divergencia
  return l
}

export function resumoEstoqueFull(linhas, envios) {
  const naFoto = linhas.filter((l) => l.naUltimaFoto)
  const soma = (k) => naFoto.reduce((s, l) => s + (l[k] ?? 0), 0)
  const div = linhas.filter((l) => l.divergencia != null && l.divergencia !== 0)
  return {
    unidadesFull: naFoto.length ? soma('informado') : null,
    aVenda: soma('aVenda'),
    bloqueado: soma('bloqueado'),
    emTransito: soma('emTransito'),
    skusComSaldo: naFoto.filter((l) => l.informado > 0).length,
    skusNaFoto: naFoto.length,
    emAndamento: envios.filter((e) => !e.liberado).reduce((s, e) => s + e.totalDefinido, 0),
    enviosEmAndamento: envios.filter((e) => !e.liberado).length,
    comDivergencia: div.length,
    faltam: div.filter((l) => l.divergencia < 0).reduce((s, l) => s - l.divergencia, 0),
    sobram: div.filter((l) => l.divergencia > 0).reduce((s, l) => s + l.divergencia, 0),
    vendido30d: linhas.length && linhas.every((l) => l.vendido30d == null) ? null : linhas.reduce((s, l) => s + (l.vendido30d ?? 0), 0),
    emRetorno30d: linhas.reduce((s, l) => s + (l.emRetorno30d ?? 0), 0),
  }
}

/** Abas: ativos (esconde SKU parado), com diferença, todos. A busca procura em TODOS. */
export function filtrarEstoqueFull(linhas, { filtro = 'ativos', busca = '' } = {}) {
  const q = norm(busca)
  if (q) {
    return linhas.filter((l) => norm(l.sku).includes(q) || norm(l.titulo).includes(q) || norm(l.codigoMagalu).includes(q))
  }
  if (filtro === 'cobrar') return linhas.filter((l) => l.naUltimaFoto && (l.bloqueado > 0 || l.emTransito > 0))
  if (filtro === 'divergencia') return linhas.filter((l) => l.divergencia != null && l.divergencia !== 0)
  if (filtro === 'ativos') return linhas.filter((l) => !l.parado)
  return linhas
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
