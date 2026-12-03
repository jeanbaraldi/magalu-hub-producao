-- Gestor Magalu: fotos do estoque Full (planilha exportada do painel da Magalu).
--
-- Medido em 03/12/2026: o estoque de GET /portfolios/stocks/{sku} é o estoque PRÓPRIO do seller
-- (o "Estoque" do card de Anúncios), não o do Full (a etiqueta "Full" do card). A API de
-- inventário do Full (services.magalu.com/logistics/v1/inventories) responde 403 para o app.
-- A fonte do saldo Full passa a ser a planilha "Estoque" do painel de Fulfillment, que a equipe
-- sobe na tela. Cada upload é uma FOTO: saldo por SKU naquele momento ("Última atualização").
--
-- Conta (tela Anúncios > Estoque Full), entre a primeira e a última foto de cada SKU:
--   esperado = saldo da 1ª foto + abastecimentos disponibilizados − vendas que saíram do Full
--   divergência = saldo da última foto − esperado

create table if not exists magalu.full_fotos (
  id          uuid primary key default gen_random_uuid(),
  account_id  text not null,
  lido_em     timestamptz not null,                 -- "Última atualização" da planilha
  arquivo     text,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  unique (account_id, lido_em)
);

create table if not exists magalu.full_foto_itens (
  foto_id       uuid not null references magalu.full_fotos (id) on delete cascade,
  account_id    text not null,
  sku           text not null check (length(btrim(sku)) > 0),   -- Código referência do produto
  codigo_magalu text,
  titulo        text,
  a_venda       integer not null check (a_venda >= 0),
  bloqueado     integer not null check (bloqueado >= 0),
  em_transito   integer check (em_transito >= 0),
  programado    integer check (programado >= 0),
  venda_30d     integer check (venda_30d >= 0),
  primary key (foto_id, sku)
);
create index if not exists full_foto_itens_sku_idx on magalu.full_foto_itens (account_id, sku);

-- Grava a foto e os itens de uma vez. Mesma "Última atualização" = mesma foto: substitui os itens.
create or replace function magalu.salvar_foto_full(p_foto jsonb, p_itens jsonb)
returns uuid
language plpgsql security invoker set search_path to ''
as $$
declare v_id uuid;
begin
  if jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'Planilha sem itens';
  end if;
  insert into magalu.full_fotos (account_id, lido_em, arquivo)
  values (p_foto->>'account_id', (p_foto->>'lido_em')::timestamptz, nullif(p_foto->>'arquivo', ''))
  on conflict (account_id, lido_em) do update set arquivo = excluded.arquivo
  returning id into v_id;
  delete from magalu.full_foto_itens where foto_id = v_id;
  insert into magalu.full_foto_itens (foto_id, account_id, sku, codigo_magalu, titulo, a_venda, bloqueado, em_transito, programado, venda_30d)
  select v_id, p_foto->>'account_id', btrim(i->>'sku'), nullif(i->>'codigo_magalu', ''), nullif(i->>'titulo', ''),
         (i->>'a_venda')::int, (i->>'bloqueado')::int, nullif(i->>'em_transito', '')::int,
         nullif(i->>'programado', '')::int, nullif(i->>'venda_30d', '')::int
    from jsonb_array_elements(p_itens) i;
  return v_id;
end $$;
revoke all on function magalu.salvar_foto_full(jsonb, jsonb) from public, anon;
grant execute on function magalu.salvar_foto_full(jsonb, jsonb) to authenticated;

alter table magalu.full_fotos      enable row level security;
alter table magalu.full_foto_itens enable row level security;
grant select, insert, update, delete on magalu.full_fotos, magalu.full_foto_itens to authenticated;
grant all on magalu.full_fotos, magalu.full_foto_itens to service_role;

-- Foto é operação (quantidades, sem valor): toda a equipe sobe e lê.
drop policy if exists full_fotos_equipe on magalu.full_fotos;
create policy full_fotos_equipe on magalu.full_fotos for all to authenticated
  using ((select magalu.papel_atual()) is not null)
  with check ((select magalu.papel_atual()) is not null);
drop policy if exists full_foto_itens_equipe on magalu.full_foto_itens;
create policy full_foto_itens_equipe on magalu.full_foto_itens for all to authenticated
  using ((select magalu.papel_atual()) is not null)
  with check ((select magalu.papel_atual()) is not null);

-- Barreira do Hub nas tabelas novas (mesmo laço do baseline; idempotente).
do $$
declare t text;
begin
  foreach t in array array['full_fotos', 'full_foto_itens'] loop
    execute format('drop policy if exists suite_acesso_pelo_hub on magalu.%I', t);
    execute format(
      'create policy suite_acesso_pelo_hub on magalu.%I as restrictive for all to authenticated
         using ((select hub.pode_acessar(''magalu''))) with check ((select hub.pode_acessar(''magalu'')))', t);
    execute format('drop policy if exists suite_loja_pelo_hub on magalu.%I', t);
    execute format(
      'create policy suite_loja_pelo_hub on magalu.%I as restrictive for all to authenticated
         using ((select hub.sem_filtro_de_loja(''magalu'')) or account_id in (select hub.minhas_lojas(''magalu'')))
         with check ((select hub.sem_filtro_de_loja(''magalu'')) or account_id in (select hub.minhas_lojas(''magalu'')))', t);
  end loop;
end $$;

notify pgrst, 'reload schema';
