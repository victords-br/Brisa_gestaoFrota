-- ============================================================================
-- Brisa Transporte — Novo tipo de usuário: FRENTISTA
-- Migração incremental. Execute UMA ETAPA por vez no SQL Editor do Supabase.
--
-- O frentista é um usuário comum (auth.users + public.profiles.role = 'frentista')
-- que acessa SOMENTE a tela "Mapa de Abastecimento" (abastecimento.html), onde
-- pode registrar, ver, editar e excluir abastecimentos. Nenhuma outra área
-- (almoxarifado, manutenção, portaria, checklist) fica liberada.
-- ============================================================================


-- ----------------------------------------------------------------------------
-- ETAPA 1 — Libera a role 'frentista' no domínio de profiles.role
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_role_check
  CHECK (role = ANY (ARRAY['motorista', 'admin', 'porteiro', 'manutencao', 'frentista']));


-- ----------------------------------------------------------------------------
-- ETAPA 2 — Permissões do frentista no Mapa de Abastecimento
-- ----------------------------------------------------------------------------

-- Recria as 4 policies incluindo o frentista (as demais roles continuam iguais).
DROP POLICY IF EXISTS mapa_abastecimento_operacao_select ON public.mapa_abastecimento;
CREATE POLICY mapa_abastecimento_operacao_select ON public.mapa_abastecimento
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.role IN ('admin', 'manutencao', 'frentista')
  ));

DROP POLICY IF EXISTS mapa_abastecimento_operacao_insert ON public.mapa_abastecimento;
CREATE POLICY mapa_abastecimento_operacao_insert ON public.mapa_abastecimento
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.role IN ('admin', 'manutencao', 'frentista')
  ));

DROP POLICY IF EXISTS mapa_abastecimento_operacao_update ON public.mapa_abastecimento;
CREATE POLICY mapa_abastecimento_operacao_update ON public.mapa_abastecimento
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.role IN ('admin', 'manutencao', 'frentista')
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.role IN ('admin', 'manutencao', 'frentista')
  ));

DROP POLICY IF EXISTS mapa_abastecimento_operacao_delete ON public.mapa_abastecimento;
CREATE POLICY mapa_abastecimento_operacao_delete ON public.mapa_abastecimento
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.role IN ('admin', 'manutencao', 'frentista')
  ));

-- Tabelas de apoio da tela (combos de veículo/linha/motorista) + acesso à tabela.
GRANT SELECT ON public.veiculos, public.linhas TO authenticated;
GRANT SELECT (id, cod_funcionario, nome_funcionario) ON public.funcionarios TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.mapa_abastecimento TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.mapa_abastecimento_id_seq TO authenticated;

NOTIFY pgrst, 'reload schema';


-- ----------------------------------------------------------------------------
-- VERIFICAÇÃO (rode depois das duas etapas)
-- ----------------------------------------------------------------------------
SELECT conname, pg_get_constraintdef(oid) AS definicao
FROM pg_constraint
WHERE conrelid = 'public.profiles'::regclass AND conname = 'profiles_role_check';

SELECT policyname, cmd
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'mapa_abastecimento'
ORDER BY policyname;


-- ----------------------------------------------------------------------------
-- COMO CRIAR O USUÁRIO FRENTISTA (rode depois da verificação)
-- ----------------------------------------------------------------------------
-- 1) Supabase Dashboard -> Authentication -> Users -> "Add user" (email + senha).
-- 2) Copie o "id" (UUID) do usuário criado e rode (troque UUID e nome):
--
-- INSERT INTO public.profiles (id, nome, role)
-- VALUES ('COLE-O-UUID-AQUI', 'Nome do Frentista', 'frentista')
-- ON CONFLICT (id) DO UPDATE SET role = 'frentista', nome = EXCLUDED.nome;
--
-- 3) Para transformar um usuário JÁ existente em frentista, use:
-- UPDATE public.profiles SET role = 'frentista' WHERE id = 'COLE-O-UUID-AQUI';
--    (ou por email: ... WHERE id = (SELECT id FROM auth.users WHERE email = 'frentista@brisa.com'))
