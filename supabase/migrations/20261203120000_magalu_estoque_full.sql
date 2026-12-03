-- Gestor Magalu: controle do estoque Full.
--
-- 1) Estoque por CD. O sync já lia GET /stocks/{sku} (saldo por canal e CD) mas guardava só a
--    soma. Agora guarda o saldo de cada CD (stock_branches) e, a cada leitura que muda algo,
--    um movimento (stock_movements). A primeira leitura de um SKU é o saldo INICIAL do extrato.
--    Só a Edge Function (service_role) grava.
-- 2) Abastecimentos (envios para o Full), lançados pela equipe no formato da tela de
--    Fulfillment da Magalu: ID/Senha, modalidade, CD de destino, datas e itens com quantidade
--    definida, divergência e disponível. A API de abastecimento ainda não foi conferida.
--
-- Conta do extrato (tela Anúncios > Estoque Full):
--   esperado = inicial + disponibilizado nos abastecimentos - vendido
--   divergência = informado pela Magalu - esperado

-- 1) Estoque por CD ---------------------------------------------------------------------
create table if not exists magalu.stock_branches (
  account_id  text not null,
  sku         text not null,
  branch_id   text not null default '',            -- '' = CD não identificado na resposta
  branch_name text,
  type        text not null check (type in ('AVAILABLE', 'RESERVED')),
  quantity    integer not null,
  read_at     timestamptz not null,                -- última leitura (mesmo sem mudança)
  primary key (account_id, sku, branch_id, type)
);

create table if not exists magalu.stock_movements (
  id          bigint generated always as identity primary key,
  account_id  text not null,
  sku         text not null,
  branch_id   text not null default '',
  branch_name text,
  type        text not null check (type in ('AVAILABLE', 'RESERVED')),
  before      integer,                             -- null no movimento inicial
  after       integer not null,
  delta       integer not null,
  kind        text not null check (kind in ('inicial', 'mudanca')),
  observed_at timestamptz not null
);
create index if not exists stock_movements_conta_idx on magalu.stock_movements (account_id, type, observed_at, id);

-- 2) Abastecimentos ---------------------------------------------------------------------
create table if not exists magalu.full_envios (
  id                 uuid primary key default gen_random_uuid(),
  account_id         text not null,
  codigo             text not null check (length(btrim(codigo)) > 0),   -- ID/Senha da Magalu
  modalidade         text,
  cd_destino         text,
  data_abastecimento date,
  chegada_cd         date,
  disponivel_em      timestamptz,                  -- "Estoque disponível"; null = em andamento
  observacao         text,
  created_by         uuid default auth.uid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (account_id, codigo)
);

create table if not exists magalu.full_envio_itens (
  envio_id     uuid not null references magalu.full_envios (id) on delete cascade,
  account_id   text not null,
  sku          text not null check (length(btrim(sku)) > 0),
  titulo       text,
  quantidade   integer not null check (quantidade > 0),               -- Qtde. definida
  divergencia  integer check (divergencia >= 0),                      -- null = não informada
  disponivel   integer check (disponivel >= 0),                       -- null = ainda não liberado
  primary key (envio_id, sku)
);
create index if not exists full_envio_itens_sku_idx on magalu.full_envio_itens (account_id, sku);

-- Grava o abastecimento e os itens de uma vez (sem estado pela metade). Roda com os
-- direitos de quem chama: RLS vale normalmente.
create or replace function magalu.salvar_envio_full(p_envio jsonb, p_itens jsonb)
returns uuid
language plpgsql security invoker set search_path to ''
as $$
declare v_id uuid;
begin
  if jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'Abastecimento sem itens';
  end if;
  v_id := nullif(p_envio->>'id', '')::uuid;
  if v_id is null then
    insert into magalu.full_envios (account_id, codigo, modalidade, cd_destino, data_abastecimento, chegada_cd, disponivel_em, observacao)
    values (p_envio->>'account_id', btrim(p_envio->>'codigo'), nullif(p_envio->>'modalidade', ''), nullif(p_envio->>'cd_destino', ''),
            nullif(p_envio->>'data_abastecimento', '')::date, nullif(p_envio->>'chegada_cd', '')::date,
            nullif(p_envio->>'disponivel_em', '')::timestamptz, nullif(p_envio->>'observacao', ''))
    returning id into v_id;
  else
    update magalu.full_envios set
      codigo = btrim(p_envio->>'codigo'), modalidade = nullif(p_envio->>'modalidade', ''),
      cd_destino = nullif(p_envio->>'cd_destino', ''),
      data_abastecimento = nullif(p_envio->>'data_abastecimento', '')::date,
      chegada_cd = nullif(p_envio->>'chegada_cd', '')::date,
      disponivel_em = nullif(p_envio->>'disponivel_em', '')::timestamptz,
      observacao = nullif(p_envio->>'observacao', ''), updated_at = now()
    where id = v_id and account_id = p_envio->>'account_id';
    if not found then raise exception 'Abastecimento não encontrado'; end if;
    delete from magalu.full_envio_itens where envio_id = v_id;
  end if;
  insert into magalu.full_envio_itens (envio_id, account_id, sku, titulo, quantidade, divergencia, disponivel)
  select v_id, p_envio->>'account_id', btrim(i->>'sku'), nullif(i->>'titulo', ''), (i->>'quantidade')::int,
         nullif(i->>'divergencia', '')::int, nullif(i->>'disponivel', '')::int
    from jsonb_array_elements(p_itens) i;
  return v_id;
end $$;
revoke all on function magalu.salvar_envio_full(jsonb, jsonb) from public, anon;
grant execute on function magalu.salvar_envio_full(jsonb, jsonb) to authenticated;

-- RLS ---------------------------------------------------------------------------------
alter table magalu.stock_branches   enable row level security;
alter table magalu.stock_movements  enable row level security;
alter table magalu.full_envios      enable row level security;
alter table magalu.full_envio_itens enable row level security;

grant select on magalu.stock_branches, magalu.stock_movements to authenticated;
grant select, insert, update, delete on magalu.full_envios, magalu.full_envio_itens to authenticated;
grant all on magalu.stock_branches, magalu.stock_movements, magalu.full_envios, magalu.full_envio_itens to service_role;

drop policy if exists stock_branches_leitura on magalu.stock_branches;
create policy stock_branches_leitura on magalu.stock_branches for select to authenticated
  using ((select magalu.papel_atual()) is not null);
drop policy if exists stock_movements_leitura on magalu.stock_movements;
create policy stock_movements_leitura on magalu.stock_movements for select to authenticated
  using ((select magalu.papel_atual()) is not null);
-- Abastecimento é operação (quantidades, sem valor): toda a equipe lança.
drop policy if exists full_envios_equipe on magalu.full_envios;
create policy full_envios_equipe on magalu.full_envios for all to authenticated
  using ((select magalu.papel_atual()) is not null)
  with check ((select magalu.papel_atual()) is not null);
drop policy if exists full_envio_itens_equipe on magalu.full_envio_itens;
create policy full_envio_itens_equipe on magalu.full_envio_itens for all to authenticated
  using ((select magalu.papel_atual()) is not null)
  with check ((select magalu.papel_atual()) is not null);

-- Barreira do Hub (repete o laço do baseline para as tabelas novas; idempotente).
do $$
declare t text;
begin
  for t in
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'magalu' and c.relkind in ('r', 'p')
  loop
    execute format('drop policy if exists suite_acesso_pelo_hub on magalu.%I', t);
    execute format(
      'create policy suite_acesso_pelo_hub on magalu.%I as restrictive for all to authenticated
         using ((select hub.pode_acessar(''magalu''))) with check ((select hub.pode_acessar(''magalu'')))', t);
  end loop;
end $$;

do $$
declare t text;
begin
  for t in
    select c.relname
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      join pg_attribute a on a.attrelid = c.oid and a.attname = 'account_id' and not a.attisdropped
     where n.nspname = 'magalu' and c.relkind in ('r', 'p')
  loop
    execute format('drop policy if exists suite_loja_pelo_hub on magalu.%I', t);
    execute format(
      'create policy suite_loja_pelo_hub on magalu.%I as restrictive for all to authenticated
         using ((select hub.sem_filtro_de_loja(''magalu'')) or account_id in (select hub.minhas_lojas(''magalu'')))
         with check ((select hub.sem_filtro_de_loja(''magalu'')) or account_id in (select hub.minhas_lojas(''magalu'')))', t);
  end loop;
end $$;

notify pgrst, 'reload schema';
