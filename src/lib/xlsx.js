/**
 * Leitor mínimo de .xlsx (sem dependência): devolve as linhas da PRIMEIRA planilha como
 * matriz de textos. Cobre o que as exportações do painel da Magalu usam: células de texto
 * (str, inlineStr, s com sharedStrings) e números. Datas saem como o texto/número gravado.
 * Usa DecompressionStream('deflate-raw') (navegadores atuais e Node 20+).
 */

const td = new TextDecoder('utf-8')

function entradasZip(buf) {
  const dv = new DataView(buf)
  let fim = -1
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65_557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { fim = i; break }
  }
  if (fim < 0) throw new Error('Arquivo não é um .xlsx válido (zip sem diretório).')
  const total = dv.getUint16(fim + 10, true)
  let p = dv.getUint32(fim + 16, true)
  const entradas = new Map()
  for (let n = 0; n < total; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Arquivo .xlsx corrompido.')
    const metodo = dv.getUint16(p + 10, true)
    const tamanho = dv.getUint32(p + 20, true)
    const nl = dv.getUint16(p + 28, true)
    const el = dv.getUint16(p + 30, true)
    const cl = dv.getUint16(p + 32, true)
    const local = dv.getUint32(p + 42, true)
    const nome = td.decode(new Uint8Array(buf, p + 46, nl))
    entradas.set(nome, { metodo, tamanho, local })
    p += 46 + nl + el + cl
  }
  return { dv, entradas }
}

async function lerEntrada(buf, dv, e) {
  const inicio = e.local + 30 + dv.getUint16(e.local + 26, true) + dv.getUint16(e.local + 28, true)
  const bytes = new Uint8Array(buf, inicio, e.tamanho)
  if (e.metodo === 0) return td.decode(bytes)
  if (e.metodo !== 8) throw new Error('Compressão do .xlsx não suportada.')
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return td.decode(await new Response(stream).arrayBuffer())
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const desescapar = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, c) => {
  if (c[0] === '#') return String.fromCodePoint(c[1] === 'x' || c[1] === 'X' ? parseInt(c.slice(2), 16) : Number(c.slice(1)))
  return ENT[c.toLowerCase()]
})
const textoDe = (xml) => desescapar([...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(''))

function coluna(ref) {
  let n = 0
  for (const ch of ref.replace(/\d+$/, '')) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

/** XML de uma planilha (sheetN.xml) + sharedStrings -> matriz de textos. Puro, testável. */
export function linhasDoXml(sheetXml, compartilhadas = []) {
  const linhas = []
  for (const r of sheetXml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const linha = []
    for (const c of r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[1]
      const corpo = c[2] ?? ''
      const ref = /\br="([A-Z]+\d+)"/.exec(attrs)?.[1]
      const tipo = /\bt="(\w+)"/.exec(attrs)?.[1] ?? 'n'
      const v = /<v>([\s\S]*?)<\/v>/.exec(corpo)?.[1]
      let valor = ''
      if (tipo === 's') valor = compartilhadas[Number(v)] ?? ''
      else if (tipo === 'inlineStr') valor = textoDe(corpo)
      else if (v != null) valor = desescapar(v)
      const i = ref ? coluna(ref) : linha.length
      while (linha.length < i) linha.push('')
      linha[i] = valor
    }
    linhas.push(linha)
  }
  return linhas
}

/** ArrayBuffer de um .xlsx -> linhas da primeira planilha. */
export async function lerXlsx(buf) {
  const { dv, entradas } = entradasZip(buf)
  const planilhas = [...entradas.keys()].filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
    .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]))
  if (!planilhas.length) throw new Error('O .xlsx não tem planilha.')
  const ss = entradas.get('xl/sharedStrings.xml')
  const compartilhadas = ss
    ? [...(await lerEntrada(buf, dv, ss)).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textoDe(m[1]))
    : []
  return linhasDoXml(await lerEntrada(buf, dv, entradas.get(planilhas[0])), compartilhadas)
}
