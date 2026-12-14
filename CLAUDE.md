# Gestor Magalu

Painel de gestão para lojas na Magalu (Magazine Luiza), no mesmo formato do Gestor Mercado
Livre: mesmo visual, menu, login e arquitetura. Faz parte da suíte do Hub: mesmo projeto
Supabase, schema **`magalu`**, acesso decidido pelo Hub.

## O que a v1 entrega
- **Dashboard** (`/dashboard`): vendas de hoje, receita, pedidos, ticket, cancelados, SKUs
  ativos/sem estoque e receita por dia (dias de Brasília).
- **Pedidos** (`/pedidos`): espelho `magalu.orders`, período, status e busca.
- **Anúncios** (`/anuncios`): espelho `magalu.skus` (portfólio), filtros de estoque.
- **Configurações** (`/configuracoes`): conectar loja pelo ID Magalu, desconectar,
  sincronizar agora.

## O que a v2 acrescentou (22/10/2026) — menu no formato do Gestor ML
Telas que só dependem de pedidos e catálogo: **Vendas Hoje**, **Tarefas**, **Performance**,
**Análise ABC**, **Produtos** (custo por SKU, importação em massa), **Rentabilidade**,
**Lucratividade**, **Impostos** (regime, alíquota, comissão da Magalu, frete %),
**Relatórios**, **Previsões** e **Alertas** (diagnóstico na tela, sem WhatsApp).
- Migration `20261022120000_magalu_gestao.sql`: `sku_costs`, `account_settings`, `tasks`.
- Regras únicas em `src/features/magalu/`: `itens.js` (itens do pedido e agregação por SKU),
  `margem.js` (`calcularMargem` e `curvaAbc`, régua 80/95 da suíte), `useGestaoConfig.js`.
- **Comissão vem da Magalu** em cada item do pedido; o % de Impostos só cobre item sem ela.
  ⚠️ **Os itens NÃO trazem a tarifa fixa por unidade** (medido 22/10/2026: R$ 5,00 ou R$ 5,50,
  sempre o mesmo valor por SKU). Ela só aparece no `amounts.commission` do PEDIDO, que é
  itens + tarifa. `itensDoPedido` separa a diferença (`tarifaFixa`, rateada por unidade) e
  `agregarPorSku` soma as duas em `comissao`. Sem a comissão do pedido ou com entrega
  cancelada, a tarifa é desconhecida e o item conta em `itensSemComissao`.
- **Frete do vendedor não vem nos pedidos**: `amounts.freight` é o que o COMPRADOR pagou e
  `freight.shared` veio vazio em todos os pedidos. O custo real de frete por pedido só existe
  na API `financial-analysis` (escopo `open:order-financial-report-seller:read`, AVAILABLE no
  client desde 22/10/2026 e pedido no login; cada loja precisa reconectar para o token ter o
  escopo). Desde 22/10/2026 é lida (ver "Análise financeira" abaixo); SKU sem medição usa o
  frete % de Impostos. Sem custo, comissão ou imposto, a margem é INDISPONÍVEL
  (com o motivo), nunca zero.
- A receita das telas por SKU soma os ITENS; a de Pedidos/Dashboard soma o total do pedido.
  Podem divergir se o pedido tiver frete/desconto fora dos itens.
- Ainda não feito (depende da API conferida): Campanhas/Ads, Promoções, Perguntas,
  Devoluções, Reclamações, Recebíveis (Estoque Full: ver abaixo).

## Estoque Full (03/12/2026) — aba de Anúncios (`/anuncios?tela=full`)
⚠️ **Medido em 03/12/2026:** `GET /portfolios/stocks/{sku}` é o estoque PRÓPRIO do seller (o
"Estoque" do card no painel), NÃO o do Full (a etiqueta "Full" do card): 7980 = 0 na API e 32 no Full.
`services.magalu.com/logistics/v1/inventories` (spec `stock`, por CD + kardex) responde **403** para o
app e a spec não lista escopo; `/logistics/v1/schedules` (spec `stockscheduling`, sem `servers`) dá 404
em `api.magalu.com`. `GET /seller/v1/logistics/warehouses` só traz o depósito do próprio seller.
- **Saldo do Full = planilha "Estoque" do painel de Fulfillment**, que a equipe sobe na tela (.xlsx lido
  no navegador por `src/lib/xlsx.js`, sem dependência). Cada upload é uma FOTO (`full_fotos` +
  `full_foto_itens`, RPC `salvar_foto_full`; mesma "Última atualização" substitui). Colunas: Código
  referência (= SKU), Código Magalu, À venda, Bloqueado, Em trânsito, Programado, Venda 30 dias.
  Saldo = À venda + Bloqueado + Em trânsito ("em trânsito" é transferência entre CDs, confirmado pelo dono
  em 14/12/2026: segue no Full; sem somar, cada transferência viraria falta falsa). 1ª foto: 03/12/2026 12:47 (loja GENPUB.199c, 48 SKUs, 261 un.).
- **Vendas do Full vêm dos pedidos**: entrega com `shipping.provider.extras.is_fulfillment = true`
  (`logistic_network.id = fulfillment`); o CD está em `branch.external_id` (300, 991, 2900, 1500…).
  Entrega do estoque próprio vem como `postagem`. Cancelada antes de sair não conta; cancelada depois
  de despachada (`shipped_at` ou `returns[]`) é RETORNO ao CD (fora da venda, mostrado à parte).
- Conta (`estoqueFull.mapper.js`): esperado = 1ª foto + abastecido ("Disponível", a partir de
  "Estoque disponível") − vendas do Full; diferença = última foto − esperado. Entre cada par de fotos o
  que sobra vira "sem explicação" no extrato. Só uma foto = sem diferença (null). CD que vende um SKU
  sem abastecimento lançado para ele = recebeu por transferência.
- **Tela = saldo corrido** (14/12/2026, pedido do dono): Produto · Último abastecimento (data e
  quantidade) · Deveria ter (com a conta escrita: "sobra + o que chegou − vendidas") · No Full hoje
  (última planilha) · Diferença. A sobra é a CALCULADA antes do último abastecimento (`linha.corrido`),
  nunca o número da Magalu, para perda antiga não sumir. Deveria ter < 0 = falta lançar abastecimento.
- **Bloqueado e em transferência com data** (14/12/2026, para cobrar a Magalu): "No Full hoje" mostra cada um
  com a data da 1ª planilha em que aparece sem interrupção (`desdeQuando`; "antes de" se já estava na 1ª).
  Filtro "Bloqueado / em transferência" lista só esses SKUs.
- ⚠️ **Planilha na loja errada** (14/12/2026): a de uma loja foi subida nas duas (a planilha não diz a
  loja). O upload confere os SKUs com o catálogo da loja selecionada (`conferirLojaDaPlanilha`): menos
  da metade no catálogo pede confirmação. Abastecimentos de jul–dez/2026 das duas lojas lançados pelos
  prints em 14/12 (GENPUB.199c: 8, dois a caminho; GENPUB.32f0 Zé Grande: 7).
- Abastecimentos continuam lançados à mão (`full_envios`, RPC `salvar_envio_full`); "CD de destino"
  vale pelo número.
- `stock_branches`/`stock_movements` (migration `20261203120000`) seguem gravadas pelo sync, mas a tela
  não usa mais: o CD vem vazio e o número é o estoque próprio.

## Análise financeira: frete real e intermediação (22/10/2026)
`magalu-sync` `kind: "financeiro"` lê `GET /seller/v1/financial-analysis/orders` (par de datas
`updated_at__gte/lte`, janela máxima de 15 dias: o período é lido em janelas) e grava cada
transação em `magalu.financial_transactions` (PK conta + código do pedido + `identifier`).
Cron `magalu-sync-financeiro` 1x/dia, 15 dias; backfill com `days: 60`.
- Categorias medidas: SALE/PRODUCT (crédito, = itens × preço), FEES/PLATFORM (tarifa fixa),
  FEES/PAYMENT_PROCESSING (MDR ~4%), COMMISSION/*, SHIPPING_SHARE e SHIPPING_COST (frete do
  vendedor), DISCOUNT, PROMOTION (débito do vendedor / crédito de subsídio), REFUND (sem SKU).
- ⚠️ **O frete compartilhado vem SEM sku**: só `entity.id` do item. `mapTransacoes` resolve
  pelo mesmo id nas outras transações do pedido.
- View `magalu.v_custos_reais_sku` (security_invoker, hoje 12 meses): unidades, venda, frete e MDR por
  SKU. `custosReaisPorSku`/`custoRealDoSku` (`margem.js`) viram frete por unidade e taxa de
  MDR; `calcularMargem(venda, custo, cfg, real)` usa o medido antes do frete %. SKU sem medição:
  frete cai no %, MDR na média da loja; MDR desconhecido fica fora da conta e marcado `semMdr`.
- A margem de Anúncios, Performance, Lucratividade e Rentabilidade passou a descontar o MDR,
  que antes não entrava: as margens caem ~4 pontos onde ele é medido.
- **Histórico de 12 meses e estimativa para quem nunca vendeu** (migration `20261026120000`):
  a view cobre 365 dias e traz a comissão (COMMISSION/*). Backfill em partes com
  `{"kind":"financeiro","days":180,"skip_days":N}` (`days` até 365 neste kind). Medido em
  22/10/2026: das 166 publicadas, só 50 tinham alguma venda. SKU sem venda recebe, nesta ordem:
  frete = média por unidade dos SKUs MEDIDOS da loja na mesma faixa de peso cobrado
  (`pesoCobradoG`: maior entre peso e C×L×A÷6000; faixas 1/2/5/10 kg; mínimo 2 SKUs), senão o
  % médio de frete da loja sobre a venda; comissão e MDR = média da loja. Tudo rotulado
  "estimado"/"média da loja" (`fonteFrete: 'estimado'`, `comissao.fonte: 'loja'`).

## Vendas Hoje "ao vivo" (24/10/2026)
Mesmo formato do Ao vivo da Shopee: cabeçalho azul com receita do dia, variação vs ontem até a
mesma hora, tiles Pedidos/Unidades/Ticket/Última venda, e barras por hora Passado/Agora/Futuro.
- **Ao vivo de verdade:** cron `magalu-sync-pedidos-ao-vivo` busca os pedidos do dia a cada
  minuto (o de 30 min segue como rede de segurança dos 3 dias). O sync só grava pedido cujo
  `updated_at` mudou (`pedidosMudados`), então o Realtime só dispara com venda nova. A tela
  ainda busca ao abrir (throttle de 2 min por loja) e o botão Atualizar força.
- O card da Magalu na Visão geral do Hub ouve o mesmo Realtime (`TABELAS_AO_VIVO` do Hub).
- **Realtime** em `magalu.orders` (migration `20261024120000`): pedido gravado pelo sync repinta
  em ~1,5 s. A releitura do espelho a cada 30 s é a rede de segurança se a publicação faltar.
- Erro do sync vem DENTRO de um 200 por loja (`erroDoSync`): a tela diz e segue mostrando o espelho.
- `dispararSync` (`magaluDb.js`) é a chamada única ao `magalu-sync`, usada também em Configurações.

## Anúncios no formato do Gestor ML (24/10/2026)
`/anuncios`: faixa de resumo, abas Todos/Ativos/Com custo/Sem custo/Não publicados (sub-filtros
em Ativos), busca por título/SKU/marca, ordenação, visão Grade ou Famílias (`payload.group.id`),
e card com fotos, status, Full, vendidos 30d, preço com desconto, estoque e **margem por
unidade no preço atual** (`margemUnitaria` → `calcularMargem`, a regra única).
- Comissão: taxa REAL das vendas de 30 dias do SKU (comissão ÷ receita, só com todos os itens
  completos); sem ela, o % configurado em Impostos. Ads da Magalu não integrado ("não integrado").
- Sem custo cadastrado a margem é indisponível e o card pede o cadastro (em `/produtos`).
  Sem papel financeiro/admin o bloco diz que o acesso não inclui custos.
- O hook lê só os campos do payload que o card usa (alias no select): o payload inteiro
  passa de 5 MB numa loja de 2.300 SKUs.
- "Sincronizar com a Magalu" roda o `magalu-sync` `kind: skus`; rodada cortada pelo tempo é PARCIAL.
## Produtos no formato do Gestor ML e da Shopee (29/10/2026)
- `/produtos` tem as abas **Catálogo** (receita, contribuição e margem por SKU em 30 dias),
  **Diagnóstico** (7 sinais do Gestor ML; sem os de visitas, que a Magalu não entrega) e
  **Custos** (a tabela de custo por SKU e a importação em massa de antes, `pages/produtos/CustosAba.jsx`).
- Fonte: `src/features/catalogo/` (`catalogo.mapper.js`, `diagnostico.mapper.js`, hook
  `useCatalogoData`). A contribuição usa `calcularMargem` com `custoRealDoSku` (frete e
  intermediação medidos), a mesma regra de Anúncios.
- "Puxar custos da Precificação" chama `precificacao.sincronizar_loja('magalu', conta)`, que
  grava em `magalu.sku_costs` o custo real do SKU. A rotina diária da Precificação
  (`precificacao-sincronizar-lojas`, 07:20 UTC) faz o mesmo sozinha.
- Componentes de render têm teste com `renderToString` (`catalogo.render.test.jsx`).


## Atendimento: perguntas, SAC e conversas para o Hub (12/11/2026, publicado)
Pedido do dono: a aba **Atendimento** do Hub precisa da Magalu na mesma fila de ML e Shopee.
Este gestor só espelha e envia; a tela é a do Hub.
- Migration `20261112120000_magalu_atendimento.sql`: `questions`, `tickets` (protocolos do SAC),
  `ticket_messages`, `conversations`, `conversation_messages`, com leitura por papel e as policies da suíte.
- Edge **`magalu-atendimento`** (`logic.ts` testado): `{cron:true}` ou `{account_id}` sincroniza;
  `{acao:"responder", tipo:"pergunta"|"protocolo"|"conversa", id, account_id, texto}` envia.
  Cron `magalu-atendimento-sync` a cada 5 min (`supabase/crons.sql`).
- Medido em 12/11 com os tokens das 2 lojas: leitura de perguntas, protocolos e conversas
  funciona (os escopos `:read` já estão no token). **Nenhum escopo de escrita está no token**:
  responder devolve `sem_escopo` até liberar no app (ID Magalu) e reconectar as lojas.
  Os nomes dos escopos de escrita (`ESCOPO_ESCRITA` em `logic.ts`) seguem o padrão dos de
  leitura e não foram confirmados num token real.
- ⚠️ Protocolos vêm com datas SEM fuso; gravadas como UTC (os prazos vêm redondos às 11:00 =
  08:00 de Brasília). Status fora da spec aparece na prática (`waiting_product_posting`): é texto livre.
- Só `waiting_seller` pede ação da loja; conversa aberta com a última mensagem do CUSTOMER idem.
- Responder exige loja liberada e nível de escrita na Magalu pelo Hub (mesmo critério do ml-proxy).
- **Publicado em 12/11/2026:** migration aplicada por SQL (registrada em `suite.migracoes`), edge
  `magalu-atendimento` v1 (`verify_jwt=false`), cron `magalu-atendimento-sync` (jobid 344, URL e anon key
  lidos do Vault, como os outros crons de produção). 1ª rodada: 1 pergunta e 1 protocolo aguardando,
  105 conversas abertas (4 com o cliente por último), 824 mensagens; nenhuma parcial.

## Regras que valem aqui (as mesmas do Gestor ML)
- **Arquitetura de 3 camadas:** página fina (`src/pages`) → `src/features/<x>/` (constantes,
  mapper puro com teste, hook único de fetch) → componentes burros (`src/components/<x>/`).
- **Ausência de dado nunca é zero.** Total de pedido ilegível fica fora da soma e a tela
  diz quantos; estoque não informado não conta como "sem estoque"; valor ausente vira "—".
- **Cancelado não é venda.** `pedidoContaComoVenda` existe em dois lugares
  (`src/features/magalu/vendas.js` e `supabase/functions/magalu-sync/logic.ts`): mexeu num,
  mexa no outro.
- **Leitura paginada com ordem total** (`lerTudo` em `features/magalu/magaluDb.js`): o
  PostgREST corta em 1000 linhas e `.range()` sem ordem estável pula linha.
- **Troca de loja nunca mostra dado da loja anterior**: os hooks guardam a conta de origem.

## Backend
- Migration `supabase/migrations/20261021120000_magalu_baseline.sql`: tabelas
  `magalu_credentials`, `skus`, `orders`, `sync_runs`, `app_config`, `role_modules`, RLS por
  papel + as policies restritivas `suite_acesso_pelo_hub` e `suite_loja_pelo_hub`. Loja
  conectada entra em `hub.lojas` **desativada** (a primeira da plataforma entra ativa).
- Edge `magalu-oauth`: lista lojas liberadas, troca o `code` do ID Magalu, desconecta.
- Edge `magalu-sync`: SKUs e pedidos, paginado, orçamento de 110 s, uma loja que falha não
  derruba as outras. Cron em `supabase/crons.sql` (pedidos a cada 30 min, SKUs 1x/dia),
  autenticado pelo segredo `CRON_SECRET` em `magalu.app_config`.
- Credenciais do app: Edge Function Secret > Hub (`hub.ler_credencial('magalu', ...)`) >
  `app_config`. Nada de credencial com prefixo `VITE_`.
- Função nova = 3 lugares: a pasta, `scripts/functions-list.txt` e `supabase/config.toml`
  (`npm test` confere).

## API da Magalu: conferida nas specs oficiais (21/10/2026)
As 27 specs ficam em `developers.magalu.com/apis/<nome>.openapi.yaml` (índice em
`/apis/index.json`, resumo para agentes em `/llms.txt`). Leia a spec antes de mexer num campo.

**Login (`magalu-oauth`, `_shared/magalu-api.ts`):**
- troca do code em `POST id.magalu.com/oauth/token` em **JSON**; renovação no mesmo endpoint
  em **`application/x-www-form-urlencoded`**; token de ~7200 s, refresh novo a cada renovação;
- a resposta do token NÃO traz a loja: ela vem de **`GET /seller/v1/portfolios/me`**
  (`tenant.id` = `account_id`, `seller.name` = nome). Claims do JWT são só plano B.

**Pedidos (`GET /seller/v1/orders`):**
- chave `id` (UUID); `code` é o número que o comprador vê (a tela mostra o `code`);
- status do pedido: `new` (pagamento não aprovado, NÃO é venda), `approved`, `cancelled`,
  `finished` (pode ter entrega cancelada). Entrega tem status próprio (`new`, `approved`,
  `invoiced`, `shipped`, `delivered`, `cancelled`, `frozen`);
- valores são INTEIROS com `normalizer` ao lado: `amounts.total / amounts.normalizer`.
  Objeto sem normalizer é ilegível (null), nunca se presume 100;
- itens em `deliveries[].items[]`: `info.sku`, `info.name`, `quantity`,
  `unit_price {value, normalizer}`, `amounts.total`, **`amounts.commission`** (comissão real);
- receita do item = `unit_price × quantity`; entrega `cancelled` fica fora da receita, e o
  `total_amount` do pedido soma só as entregas ativas;
- a margem usa a comissão que a Magalu informa por item. O % de Impostos só entra num SKU em
  que algum item veio sem comissão;
- filtros `updated_at__gte` (o sync usa: pega pedido novo e mudança de status) e
  `purchased_at__gte`; `_sort` só aceita `purchased_at:asc|desc`.

**Produtos (`GET /seller/v1/portfolios/skus`, máx. 100 por página):**
- campos `sku`, `title`, `status` (`PUBLISHED`, `UNPUBLISHED`, `BLOCKED`, `UNDER_REVIEW`,
  `DELETING`, `DELETED`), `images[].reference`. A lista NÃO traz preço nem estoque;
- preço em `GET /prices/{sku}` (por canal: `price`, `list_price`, `normalizer`) e estoque em
  `GET /stocks/{sku}` (por canal e CD; soma só `type=AVAILABLE`, `RESERVED` não é vendável).
  Canal Magalu de produção: `9fe0d853-732b-4e4a-a0b0-cff988ed043d`;
- o sync grava preço/estoque à parte e só o que foi lido: nunca apaga um valor conhecido com
  null. SKU sem leitura deixa a rodada PARCIAL e diz quantos.

**Padrões gerais:** paginação `_limit` + `_offset` (a API pode devolver menos que o pedido:
vale `meta.page.limit`) ou cursor (`_paginate=cursor`, `meta.links.next`); 429 é limite por
seller e módulo; teto de 5.000 no offset relatado por integradores (o sync para como PARCIAL).

**Telas que faltam e as specs delas:** Campanhas (`campaign.ads`, `metric.ads`,
`financial.ads`), Promoções (`promotions`), Perguntas (`questions`, em `services.magalu.com`),
Devoluções/Reclamações (`sac.yaml`), Recebíveis (`financial-analysis`: CREDIT soma, DEBIT
subtrai, INFORMATIVE fora, janela máx. 15 dias), Estoque fulfillment (`stock`).
**Escopos (22/10/2026):** os de leitura dessas telas já estão AVAILABLE no client e pedidos no
login (`MAGALU_ESCOPOS_PADRAO`); a lista certa sai de `idm scope list` (singular). **Magalu Ads
não existe no catálogo do IDM**: `add-scope` com `open:ads-*` responde "do not belong to a
public API product". Escopo que o client não tem derruba o login: confira antes de acrescentar.

## Comandos
`npm run dev` · `npm run build` · `npm test` (lista de functions + vitest) ·
`deno test --no-lock --node-modules-dir=none -A supabase/functions/`
