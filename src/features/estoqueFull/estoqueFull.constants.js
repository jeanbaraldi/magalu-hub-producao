export const ABAS_ANUNCIOS = [
  { value: 'portfolio', label: 'Portfólio' },
  { value: 'full', label: 'Estoque Full' },
]

// "Ativos" esconde SKU parado (sem saldo, sem envio, sem venda recente e sem diferença).
// A busca procura em todos.
export const FILTROS_FULL = [
  { value: 'ativos', label: 'Ativos' },
  { value: 'divergencia', label: 'Com diferença' },
  { value: 'cobrar', label: 'Bloqueado / em transferência' },
  { value: 'todos', label: 'Todos da planilha' },
]

// Sugestão do campo (texto livre): só a modalidade vista na tela da Magalu até agora.
export const MODALIDADES = ['Coleta Magalu']

export const PAGE_SIZE_FULL = 50
