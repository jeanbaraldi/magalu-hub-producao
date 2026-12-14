import { useRef, useState } from 'react'
import { Upload, FileSpreadsheet, Trash2 } from 'lucide-react'
import Button from '../ui/Button'
import { dataHora } from '../magalu/formatos'

/**
 * Upload da planilha "Estoque" do Fulfillment (cada upload = uma foto do Full) e lista das fotos.
 * `onSubir(arquivo)` lança com a mensagem do erro; devolve { lidoEm, skus }.
 */
export default function FotosBarra({ fotos, ultimaFoto, onSubir, onExcluir }) {
  const input = useRef(null)
  const [estado, setEstado] = useState({ enviando: false, msg: null, erro: null })
  const [verTodas, setVerTodas] = useState(false)

  const escolher = async (e) => {
    const arquivo = e.target.files?.[0]
    e.target.value = ''
    if (!arquivo) return
    setEstado({ enviando: true, msg: null, erro: null })
    try {
      let r = await onSubir(arquivo)
      if (r?.confirmar) {
        if (!window.confirm(r.confirmar)) { setEstado({ enviando: false, msg: null, erro: 'Planilha não gravada: confira a loja selecionada no topo.' }); return }
        r = await onSubir(arquivo, { forcar: true })
      }
      setEstado({ enviando: false, erro: null, msg: r ? `Foto de ${dataHora(r.lidoEm)} gravada: ${r.skus} SKUs.` : null })
    } catch (err) {
      setEstado({ enviando: false, msg: null, erro: err.message })
    }
  }

  const lista = [...fotos].reverse()
  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-slate-900">Planilha do Full</h3>
          <p className="text-xs text-slate-500">
            {ultimaFoto
              ? <>Última foto: <strong>{dataHora(ultimaFoto)}</strong> · {fotos.length} foto(s). Suba a planilha todo dia, com a loja certa selecionada no topo.</>
              : 'Painel da Magalu > Fulfillment > Estoque > exportar. O saldo do Full vem dessa planilha (a API só traz o seu estoque próprio).'}
          </p>
        </div>
        <input ref={input} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" onChange={escolher} />
        <Button size="sm" icon={Upload} onClick={() => input.current?.click()} disabled={estado.enviando}>
          {estado.enviando ? 'Lendo planilha…' : 'Subir planilha (.xlsx)'}
        </Button>
      </div>
      {estado.msg && <p className="mt-2 text-xs text-emerald-700 bg-emerald-50 rounded-lg px-3 py-2">{estado.msg}</p>}
      {estado.erro && <p className="mt-2 text-xs text-red-700 bg-red-50 rounded-lg px-3 py-2">{estado.erro}</p>}
      {lista.length > 0 && (
        <div className="mt-3">
          <button type="button" className="text-xs text-mg-blue font-semibold" onClick={() => setVerTodas((x) => !x)}>
            {verTodas ? 'Esconder fotos' : 'Ver fotos'}
          </button>
          {verTodas && (
            <ul className="mt-2 divide-y divide-slate-100 border border-slate-200 rounded-xl">
              {lista.map((f) => (
                <li key={f.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <FileSpreadsheet aria-hidden="true" size={14} className="text-emerald-600 shrink-0" />
                  <span className="tabular-nums w-32 shrink-0">{dataHora(f.lidoEm)}</span>
                  <span className="flex-1 truncate text-xs text-slate-500">{f.arquivo ?? '—'} · {f.itens.length} SKUs</span>
                  <button
                    type="button" aria-label={`Excluir a foto de ${dataHora(f.lidoEm)}`}
                    className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50"
                    onClick={() => { if (window.confirm('Excluir esta foto? A conta passa a usar as outras.')) onExcluir(f.id).catch((e) => setEstado({ enviando: false, msg: null, erro: e.message })) }}
                  >
                    <Trash2 aria-hidden="true" size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
