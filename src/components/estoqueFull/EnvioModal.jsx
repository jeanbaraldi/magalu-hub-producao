import { useState } from 'react'
import { Truck, Trash2, Plus, X, ClipboardPaste } from 'lucide-react'
import Modal from '../ui/Modal'
import Button from '../ui/Button'
import { MODALIDADES } from '../../features/estoqueFull/estoqueFull.constants'
import { envioParaForm, validarEnvio, lerLinhasColadas, itemVazio } from '../../features/estoqueFull/estoqueFull.mapper'

const campoCls = 'w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mg-blue'
const celCls = 'w-full h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mg-blue'

/**
 * Lançar (envio = null) ou editar um abastecimento, com os campos da tela da Magalu.
 * Remontar (key) a cada abertura.
 */
export default function EnvioModal({ open, envio, titulos, onClose, onSalvar, onExcluir }) {
  const editando = !!envio
  const [form, setForm] = useState(() => envioParaForm(envio))
  const [erro, setErro] = useState(null)
  const [aviso, setAviso] = useState(null)
  const [salvando, setSalvando] = useState(false)
  const [colando, setColando] = useState(false)
  const [colado, setColado] = useState('')
  const [confirmandoExclusao, setConfirmandoExclusao] = useState(false)

  const set = (k) => (e) => { setForm((f) => ({ ...f, [k]: e.target.value })); setErro(null) }
  const setItem = (idx, k) => (e) => {
    const v = e.target.value
    setForm((f) => ({ ...f, itens: f.itens.map((it, i) => (i === idx ? { ...it, [k]: v } : it)) }))
    setErro(null)
  }
  const removerItem = (idx) => setForm((f) => ({ ...f, itens: f.itens.length > 1 ? f.itens.filter((_, i) => i !== idx) : [itemVazio()] }))
  const adicionarItem = () => setForm((f) => ({ ...f, itens: [...f.itens, itemVazio()] }))

  function aplicarColagem() {
    const { itens, ignoradas } = lerLinhasColadas(colado)
    if (itens.length === 0) { setAviso('Nenhuma linha reconhecida. Use “SKU quantidade” por linha ou cole a tabela da Magalu.'); return }
    setForm((f) => ({ ...f, itens: [...f.itens.filter((i) => i.sku.trim() || String(i.quantidade).trim()), ...itens] }))
    setAviso(`${itens.length} item(ns) incluído(s)${ignoradas.length ? `, ${ignoradas.length} linha(s) ignorada(s)` : ''}.`)
    setColado('')
    setColando(false)
  }

  // Ao marcar o estoque como disponível, sugere "Disponível" = qtde. definida nos itens vazios
  // (na tela da Magalu costuma ser igual). A pessoa confere e corrige antes de salvar.
  function preencherDisponivel() {
    setForm((f) => ({
      ...f,
      itens: f.itens.map((i) => (String(i.disponivel).trim() || !String(i.quantidade).trim() ? i : { ...i, disponivel: String(i.quantidade).trim() })),
    }))
  }

  async function salvar(e) {
    e.preventDefault()
    const r = validarEnvio(form)
    if (r.erro) { setErro(r.erro); return }
    setSalvando(true)
    try {
      await onSalvar(r)
      onClose()
    } catch (err) {
      setErro(`Não foi possível salvar: ${err.message}`)
    } finally {
      setSalvando(false)
    }
  }

  async function excluir() {
    setSalvando(true)
    try {
      await onExcluir()
      onClose()
    } catch (err) {
      setErro(`Não foi possível excluir: ${err.message}`)
      setConfirmandoExclusao(false)
    } finally {
      setSalvando(false)
    }
  }

  const fechar = salvando ? undefined : onClose
  return (
    <Modal open={open} onClose={fechar} size="xl">
      <form onSubmit={salvar} className="flex flex-col min-h-0">
        <Modal.Header icon={Truck} iconColor="text-white" title={editando ? `Abastecimento #${envio.codigo}` : 'Lançar abastecimento'} subtitle="Mesmos campos da tela Fulfillment > Abastecimentos da Magalu" onClose={fechar} />
        <Modal.Body className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Campo id="e-codigo" label="ID/Senha *"><input id="e-codigo" className={campoCls} value={form.codigo} onChange={set('codigo')} placeholder="258876" /></Campo>
            <Campo id="e-mod" label="Modalidade">
              <input id="e-mod" list="e-modalidades" className={campoCls} value={form.modalidade} onChange={set('modalidade')} />
              <datalist id="e-modalidades">{MODALIDADES.map((m) => <option key={m} value={m} />)}</datalist>
            </Campo>
            <Campo id="e-cd" label="CD de destino"><input id="e-cd" className={campoCls} value={form.cd_destino} onChange={set('cd_destino')} placeholder="CD 300 (o número do CD)" /></Campo>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Campo id="e-data" label="Data de abastecimento"><input id="e-data" type="date" className={campoCls} value={form.data_abastecimento} onChange={set('data_abastecimento')} /></Campo>
            <Campo id="e-chegada" label="Chegada ao CD"><input id="e-chegada" type="date" className={campoCls} value={form.chegada_cd} onChange={set('chegada_cd')} /></Campo>
            <Campo id="e-disp" label="Estoque disponível em" hint="Vazio = ainda em andamento (não entra no saldo)">
              <input id="e-disp" type="datetime-local" className={campoCls} value={form.disponivel_em} onChange={(e) => { set('disponivel_em')(e); if (e.target.value) preencherDisponivel() }} />
            </Campo>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <h3 className="text-sm font-semibold text-slate-700">Produtos</h3>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" icon={ClipboardPaste} onClick={() => setColando((c) => !c)}>Colar linhas</Button>
                <Button size="sm" variant="secondary" icon={Plus} onClick={adicionarItem}>Item</Button>
              </div>
            </div>
            {colando && (
              <div className="mb-3 space-y-2">
                <textarea
                  aria-label="Linhas coladas" rows={5} value={colado} onChange={(e) => setColado(e.target.value)}
                  placeholder={'Cole a tabela “Produtos” da Magalu, ou uma linha por item:\n7246  13\n8081;3'}
                  className="w-full rounded-xl border border-slate-200 p-3 text-sm font-mono focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mg-blue"
                />
                <Button size="sm" onClick={aplicarColagem}>Incluir itens</Button>
              </div>
            )}
            {aviso && <p className="text-xs text-slate-600 mb-2">{aviso}</p>}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-slate-500">
                  <tr>
                    <th className="text-left font-semibold pb-1 pr-2">Cód. seller (SKU)</th>
                    <th className="text-right font-semibold pb-1 px-2 w-24">Qtde. definida</th>
                    <th className="text-right font-semibold pb-1 px-2 w-24">Divergências</th>
                    <th className="text-right font-semibold pb-1 px-2 w-24">Disponível</th>
                    <th className="w-8" />
                  </tr>
                </thead>
                <tbody>
                  {form.itens.map((it, i) => {
                    const titulo = it.titulo || titulos.get(it.sku.trim())
                    return (
                      <tr key={i} className="align-top">
                        <td className="pr-2 py-1">
                          <input aria-label={`SKU do item ${i + 1}`} className={`${celCls} font-mono`} value={it.sku} onChange={setItem(i, 'sku')} />
                          {it.sku.trim() && <p className={`text-[11px] mt-0.5 truncate max-w-[260px] ${titulo ? 'text-slate-400' : 'text-amber-700'}`}>{titulo ?? 'SKU não encontrado no catálogo'}</p>}
                        </td>
                        <td className="px-2 py-1"><input aria-label={`Quantidade definida do item ${i + 1}`} inputMode="numeric" className={`${celCls} text-right`} value={it.quantidade} onChange={setItem(i, 'quantidade')} /></td>
                        <td className="px-2 py-1"><input aria-label={`Divergências do item ${i + 1}`} inputMode="numeric" className={`${celCls} text-right`} value={it.divergencia} onChange={setItem(i, 'divergencia')} placeholder="—" /></td>
                        <td className="px-2 py-1"><input aria-label={`Disponível do item ${i + 1}`} inputMode="numeric" className={`${celCls} text-right`} value={it.disponivel} onChange={setItem(i, 'disponivel')} placeholder="—" /></td>
                        <td className="py-1">
                          <button type="button" aria-label={`Remover item ${i + 1}`} onClick={() => removerItem(i)} className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"><X aria-hidden="true" size={14} /></button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <Campo id="e-obs" label="Observação">
            <textarea id="e-obs" rows={2} className="w-full rounded-xl border border-slate-200 p-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mg-blue" value={form.observacao} onChange={set('observacao')} />
          </Campo>

          {erro && <p role="alert" className="text-sm text-rose-700">{erro}</p>}
          {confirmandoExclusao && (
            <div role="alertdialog" className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-sm text-rose-800 space-y-2">
              <p>Excluir o abastecimento <strong>#{envio.codigo}</strong>? O saldo esperado dos SKUs dele será recalculado sem ele.</p>
              <div className="flex gap-2">
                <Button variant="danger" size="sm" onClick={excluir} loading={salvando}>Excluir de vez</Button>
                <Button variant="secondary" size="sm" onClick={() => setConfirmandoExclusao(false)} disabled={salvando}>Cancelar</Button>
              </div>
            </div>
          )}
        </Modal.Body>
        <Modal.Footer className="justify-between">
          <div>
            {editando && !confirmandoExclusao && (
              <Button variant="ghost" icon={Trash2} onClick={() => setConfirmandoExclusao(true)} disabled={salvando} className="text-rose-600 hover:bg-rose-50">Excluir</Button>
            )}
          </div>
          <div className="flex gap-3">
            <Button variant="secondary" onClick={onClose} disabled={salvando}>Cancelar</Button>
            <Button type="submit" loading={salvando && !confirmandoExclusao}>{editando ? 'Salvar' : 'Lançar'}</Button>
          </div>
        </Modal.Footer>
      </form>
    </Modal>
  )
}

function Campo({ id, label, hint, children }) {
  return (
    <div>
      <label htmlFor={id} className="text-sm font-semibold text-slate-700">{label}</label>
      <div className="mt-1">{children}</div>
      {hint && <p className="text-[11px] text-slate-400 mt-0.5">{hint}</p>}
    </div>
  )
}
