import { describe, it, expect } from 'vitest'
import { deflateRawSync } from 'node:zlib'
import { lerXlsx, linhasDoXml } from './xlsx'

// Monta um zip mínimo (deflate) com os arquivos dados.
function zip(arquivos) {
  const enc = new TextEncoder()
  const locais = []
  const centrais = []
  let offset = 0
  for (const [nome, texto] of Object.entries(arquivos)) {
    const n = enc.encode(nome)
    const dados = deflateRawSync(enc.encode(texto))
    const l = Buffer.alloc(30)
    l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(8, 8); l.writeUInt32LE(dados.length, 18); l.writeUInt16LE(n.length, 26)
    const c = Buffer.alloc(46)
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(dados.length, 20); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(offset, 42)
    locais.push(l, n, dados)
    centrais.push(c, n)
    offset += 30 + n.length + dados.length
  }
  const dir = Buffer.concat(centrais)
  const fim = Buffer.alloc(22)
  fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(centrais.length / 2, 10); fim.writeUInt32LE(dir.length, 12); fim.writeUInt32LE(offset, 16)
  const b = Buffer.concat([...locais, dir, fim])
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)
}

describe('xlsx', () => {
  it('lê texto inline, sharedStrings, números e células puladas', async () => {
    const sheet = '<worksheet><sheetData>'
      + '<row r="1"><c r="A1" t="str"><v>Código</v></c><c r="B1" t="s"><v>0</v></c></row>'
      + '<row r="2"><c r="A2" t="inlineStr"><is><t>7980 &amp; cia</t></is></c><c r="C2"><v>32</v></c><c r="D2"/></row>'
      + '</sheetData></worksheet>'
    const buf = zip({ 'xl/sharedStrings.xml': '<sst><si><t>À venda</t></si></sst>', 'xl/worksheets/sheet1.xml': sheet })
    expect(await lerXlsx(buf)).toEqual([['Código', 'À venda'], ['7980 & cia', '', '32', '']])
  })

  it('recusa arquivo que não é zip', async () => {
    await expect(lerXlsx(new ArrayBuffer(40))).rejects.toThrow(/xlsx/)
  })

  it('linhasDoXml sem referência de célula segue a ordem', () => {
    expect(linhasDoXml('<row><c t="str"><v>a</v></c><c><v>1</v></c></row>')).toEqual([['a', '1']])
  })
})
