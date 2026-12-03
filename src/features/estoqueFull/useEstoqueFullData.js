import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../../context/AppContext'
import { supabase } from '../../lib/supabase'
import { lerTudo, lerPedidos, lerSkus } from '../magalu/magaluDb'
import { useGestaoConfig } from '../magalu/useGestaoConfig'
import { mapEnvio, montarEstoqueFull, resumoEstoqueFull } from './estoqueFull.mapper'
import { JANELA_TRANSFERENCIAS_DIAS } from './estoqueFull.constants'

const SEM_TITULOS = new Map()

/**
 * Único ponto de fetch do Estoque Full: saldo e movimentos por CD, abastecimentos, catálogo
 * (títulos) e pedidos desde o início do acompanhamento.
 * Pedidos só para admin/financeiro (RLS): para os demais o esperado fica indisponível.
 */
export function useEstoqueFullData() {
  const { contaId, isConnected } = useApp()
  const { podeVerValores, loading: carregandoPapel } = useGestaoConfig()
  const [estado, setEstado] = useState({ conta: null, movimentos: [], saldos: [], envios: [], pedidos: null, titulos: new Map(), error: null })
  const [loading, setLoading] = useState(false)
  const pedido = useRef(0)

  const carregar = useCallback(async () => {
    if (!contaId || carregandoPapel) return
    const meu = ++pedido.current
    setLoading(true)
    try {
      const daLoja = (q) => q.eq('account_id', contaId)
      const [movimentos, saldos, envios, skus] = await Promise.all([
        lerTudo('stock_movements', 'sku, branch_id, branch_name, type, before, after, delta, kind, observed_at',
          (q) => daLoja(q).eq('type', 'AVAILABLE').order('observed_at', { ascending: true }).order('id', { ascending: true })),
        lerTudo('stock_branches', 'sku, branch_id, branch_name, type, quantity, read_at',
          (q) => daLoja(q).eq('type', 'AVAILABLE').order('sku').order('branch_id')),
        lerTudo('full_envios', 'id, codigo, modalidade, cd_destino, data_abastecimento, chegada_cd, disponivel_em, observacao, full_envio_itens(sku, titulo, quantidade, divergencia, disponivel)',
          (q) => daLoja(q).order('created_at', { ascending: false }).order('id')),
        lerSkus(contaId),
      ])
      const inicio = movimentos.find((m) => m.kind === 'inicial')?.observed_at ?? null
      // Sem início ainda não há vendas a descontar; sem acesso a pedidos, null (não zero).
      let pedidos = null
      if (podeVerValores) pedidos = inicio ? await lerPedidos(contaId, inicio) : []
      if (meu !== pedido.current) return
      setEstado({
        conta: contaId, movimentos, saldos, envios: envios.map(mapEnvio), pedidos,
        titulos: new Map(skus.map((s) => [String(s.sku), s.title])), error: null,
      })
    } catch (e) {
      if (meu !== pedido.current) return
      setEstado({ conta: contaId, movimentos: [], saldos: [], envios: [], pedidos: null, titulos: new Map(), error: e.message })
    } finally {
      if (meu === pedido.current) setLoading(false)
    }
  }, [contaId, podeVerValores, carregandoPapel])

  useEffect(() => { carregar() }, [carregar])

  const daConta = estado.conta === contaId
  const calculo = useMemo(() => {
    if (!daConta) return { linhas: [], transferencias: [] }
    return montarEstoqueFull(estado)
  }, [daConta, estado])
  const envios = daConta ? estado.envios : []
  const resumo = useMemo(
    () => resumoEstoqueFull(calculo.linhas, envios, calculo.transferencias, new Date(), JANELA_TRANSFERENCIAS_DIAS),
    [calculo, envios],
  )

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
    linhas: calculo.linhas, transferencias: calculo.transferencias, envios, resumo,
    titulos: daConta ? estado.titulos : SEM_TITULOS,
    semAcessoPedidos: !podeVerValores,
    loading: loading || carregandoPapel || (!!contaId && !daConta),
    error: daConta ? estado.error : null,
    salvarEnvio, excluirEnvio, refetch: carregar, isConnected,
  }
}
