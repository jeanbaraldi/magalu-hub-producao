import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../../context/AppContext'
import { supabase } from '../../lib/supabase'
import { lerXlsx } from '../../lib/xlsx'
import { lerTudo, lerPedidos, lerSkus } from '../magalu/magaluDb'
import { useGestaoConfig } from '../magalu/useGestaoConfig'
import { conferirLojaDaPlanilha, lerPlanilhaFull, mapEnvio, mapFoto, montarEstoqueFull, resumoEstoqueFull } from './estoqueFull.mapper'

const SEM_TITULOS = new Map()
const DIA = 86_400_000
// Pedidos lidos desde 30 dias antes da 1ª foto: vendas por CD dos últimos 30 dias e
// retornos de pedidos comprados antes da foto e cancelados depois.
const MARGEM_PEDIDOS_DIAS = 30

/**
 * Único ponto de fetch do Estoque Full: fotos da planilha do Fulfillment, abastecimentos,
 * catálogo (títulos) e pedidos. Pedidos só para admin/financeiro (RLS): para os demais o
 * esperado fica indisponível.
 */
export function useEstoqueFullData() {
  const { contaId, isConnected } = useApp()
  const { podeVerValores, loading: carregandoPapel } = useGestaoConfig()
  const [estado, setEstado] = useState({ conta: null, fotos: [], envios: [], pedidos: null, titulos: new Map(), error: null })
  const [loading, setLoading] = useState(false)
  const pedido = useRef(0)

  const carregar = useCallback(async () => {
    if (!contaId || carregandoPapel) return
    const meu = ++pedido.current
    setLoading(true)
    try {
      const daLoja = (q) => q.eq('account_id', contaId)
      const [fotos, envios, skus] = await Promise.all([
        lerTudo('full_fotos', 'id, lido_em, arquivo, full_foto_itens(sku, codigo_magalu, titulo, a_venda, bloqueado, em_transito, programado, venda_30d)',
          (q) => daLoja(q).order('lido_em', { ascending: true }).order('id')),
        lerTudo('full_envios', 'id, codigo, modalidade, cd_destino, data_abastecimento, chegada_cd, disponivel_em, observacao, full_envio_itens(sku, titulo, quantidade, divergencia, disponivel)',
          (q) => daLoja(q).order('created_at', { ascending: false }).order('id')),
        lerSkus(contaId),
      ])
      const primeira = fotos[0]?.lido_em ? new Date(fotos[0].lido_em).getTime() : Date.now()
      const desde = new Date(Math.min(primeira, Date.now()) - MARGEM_PEDIDOS_DIAS * DIA).toISOString()
      const pedidos = podeVerValores ? await lerPedidos(contaId, desde) : null
      if (meu !== pedido.current) return
      setEstado({
        conta: contaId, fotos: fotos.map(mapFoto), envios: envios.map(mapEnvio), pedidos,
        titulos: new Map(skus.map((s) => [String(s.sku), s.title])), error: null,
      })
    } catch (e) {
      if (meu !== pedido.current) return
      setEstado({ conta: contaId, fotos: [], envios: [], pedidos: null, titulos: new Map(), error: e.message })
    } finally {
      if (meu === pedido.current) setLoading(false)
    }
  }, [contaId, podeVerValores, carregandoPapel])

  useEffect(() => { carregar() }, [carregar])

  const daConta = estado.conta === contaId
  const calculo = useMemo(() => {
    if (!daConta) return { linhas: [], ultimaFoto: null, totalFotos: 0 }
    return montarEstoqueFull(estado)
  }, [daConta, estado])
  const envios = daConta ? estado.envios : []
  const resumo = useMemo(() => resumoEstoqueFull(calculo.linhas, envios), [calculo, envios])

  /**
   * Lê o .xlsx no navegador e grava a foto. Devolve { lidoEm, skus }, ou { confirmar } quando a
   * planilha parece ser de outra loja (a tela pergunta e chama de novo com { forcar: true }).
   */
  const subirPlanilha = useCallback(async (arquivo, { forcar = false } = {}) => {
    if (!contaId) return null
    const lida = lerPlanilhaFull(await lerXlsx(await arquivo.arrayBuffer()))
    if (lida.erro) throw new Error(lida.erro)
    const loja = conferirLojaDaPlanilha(lida.itens, estado.conta === contaId ? estado.titulos : new Map())
    if (loja.suspeita && !forcar) {
      return { confirmar: `Só ${loja.naLoja} dos ${loja.total} SKUs desta planilha estão no catálogo da loja selecionada. Ela parece ser de OUTRA loja. Gravar mesmo assim nesta loja?` }
    }
    const { error } = await supabase.rpc('salvar_foto_full', {
      p_foto: { account_id: contaId, lido_em: lida.lidoEm, arquivo: arquivo.name }, p_itens: lida.itens,
    })
    if (error) throw new Error(error.message)
    await carregar()
    return { lidoEm: lida.lidoEm, skus: lida.itens.length }
  }, [contaId, carregar, estado.conta, estado.titulos])

  const excluirFoto = useCallback(async (id) => {
    const { error } = await supabase.from('full_fotos').delete().eq('id', id).eq('account_id', contaId)
    if (error) throw new Error(error.message)
    await carregar()
  }, [contaId, carregar])

  const salvarEnvio = useCallback(async ({ envio, itens }) => {
    if (!contaId) return
    const { error } = await supabase.rpc('salvar_envio_full', { p_envio: { ...envio, account_id: contaId }, p_itens: itens })
    if (error) {
      if (/full_envios_account_id_codigo_key|duplicate key/i.test(error.message)) throw new Error(`Já existe um abastecimento com o ID ${envio.codigo}.`)
      throw new Error(error.message)
    }
    await carregar()
  }, [contaId, carregar])

  const excluirEnvio = useCallback(async (id) => {
    const { error } = await supabase.from('full_envios').delete().eq('id', id).eq('account_id', contaId)
    if (error) throw new Error(error.message)
    await carregar()
  }, [contaId, carregar])

  return {
    linhas: calculo.linhas, envios, resumo,
    fotos: daConta ? estado.fotos : [],
    ultimaFoto: calculo.ultimaFoto,
    titulos: daConta ? estado.titulos : SEM_TITULOS,
    semAcessoPedidos: !podeVerValores,
    loading: loading || carregandoPapel || (!!contaId && !daConta),
    error: daConta ? estado.error : null,
    subirPlanilha, excluirFoto, salvarEnvio, excluirEnvio, refetch: carregar, isConnected,
  }
}
