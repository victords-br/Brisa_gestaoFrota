-- ============================================================================
-- Brisa Transporte — Mapa de Abastecimento
-- Migração incremental. Execute UMA ETAPA por vez no SQL Editor do Supabase.
--
-- A tabela public.mapa_abastecimento JÁ EXISTE (schema base) e já contém dados
-- (importados por CSV). Nada é recriado aqui — apenas integridade e permissões.
-- ============================================================================


-- ----------------------------------------------------------------------------
-- ETAPA 1 — Domínio do tipo de combustível + índices de consulta
-- ----------------------------------------------------------------------------

-- O default original era o texto concatenado
-- 'GASOLINA, DIESEL S10, DIESEL S500' (um valor inválido por registro).
ALTER TABLE public.mapa_abastecimento
  ALTER COLUMN tipo_abastecimento DROP DEFAULT;

ALTER TABLE public.mapa_abastecimento
  ALTER COLUMN tipo_abastecimento SET DEFAULT NULL;

-- Remove o valor inválido herdado do default antigo (apenas o texto exato).
UPDATE public.mapa_abastecimento
   SET tipo_abastecimento = NULL
 WHERE tipo_abastecimento IS NOT NULL
   AND upper(trim(tipo_abastecimento)) = 'GASOLINA, DIESEL S10, DIESEL S500';

-- Normaliza (maiúsculas/trim) os registros que já estão dentro da lista.
UPDATE public.mapa_abastecimento
   SET tipo_abastecimento = upper(trim(tipo_abastecimento))
 WHERE tipo_abastecimento IS NOT NULL
   AND upper(trim(tipo_abastecimento)) IN ('GASOLINA', 'DIESEL S10', 'DIESEL S500')
   AND tipo_abastecimento <> upper(trim(tipo_abastecimento));

-- Regra de domínio. NOT VALID: não trava linhas antigas que ainda estejam fora
-- da lista; vale para toda gravação nova. Rode o VALIDATE (comentado) quando
-- confirmar que os dados antigos já estão normalizados.
ALTER TABLE public.mapa_abastecimento
  DROP CONSTRAINT IF EXISTS mapa_abastecimento_tipo_check;

ALTER TABLE public.mapa_abastecimento
  ADD CONSTRAINT mapa_abastecimento_tipo_check
  CHECK (tipo_abastecimento IS NULL OR tipo_abastecimento IN ('GASOLINA', 'DIESEL S10', 'DIESEL S500'))
  NOT VALID;

-- ALTER TABLE public.mapa_abastecimento
--   VALIDATE CONSTRAINT mapa_abastecimento_tipo_check;

CREATE INDEX IF NOT EXISTS mapa_abastecimento_veiculo_idx ON public.mapa_abastecimento (veiculo_id);
CREATE INDEX IF NOT EXISTS mapa_abastecimento_data_idx ON public.mapa_abastecimento (data);
CREATE INDEX IF NOT EXISTS mapa_abastecimento_linha_idx ON public.mapa_abastecimento (linha_id);


-- ----------------------------------------------------------------------------
-- ETAPA 2 — RLS e permissões (admin e manutenção)
-- ----------------------------------------------------------------------------

ALTER TABLE public.mapa_abastecimento ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS mapa_abastecimento_operacao_select ON public.mapa_abastecimento;
CREATE POLICY mapa_abastecimento_operacao_select ON public.mapa_abastecimento
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.role IN ('admin', 'manutencao')
  ));

DROP POLICY IF EXISTS mapa_abastecimento_operacao_insert ON public.mapa_abastecimento;
CREATE POLICY mapa_abastecimento_operacao_insert ON public.mapa_abastecimento
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.role IN ('admin', 'manutencao')
  ));

DROP POLICY IF EXISTS mapa_abastecimento_operacao_update ON public.mapa_abastecimento;
CREATE POLICY mapa_abastecimento_operacao_update ON public.mapa_abastecimento
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.role IN ('admin', 'manutencao')
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.role IN ('admin', 'manutencao')
  ));

DROP POLICY IF EXISTS mapa_abastecimento_operacao_delete ON public.mapa_abastecimento;
CREATE POLICY mapa_abastecimento_operacao_delete ON public.mapa_abastecimento
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.role IN ('admin', 'manutencao')
  ));

REVOKE ALL ON public.mapa_abastecimento FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.mapa_abastecimento TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.mapa_abastecimento_id_seq TO authenticated;

NOTIFY pgrst, 'reload schema';


-- ----------------------------------------------------------------------------
-- VERIFICAÇÃO (rode depois das duas etapas)
-- ----------------------------------------------------------------------------
SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'mapa_abastecimento'
ORDER BY ordinal_position;

SELECT policyname, cmd
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'mapa_abastecimento'
ORDER BY policyname;

-- Tipos distintos que existem hoje (para conferir se sobrou algum valor fora da lista).
SELECT tipo_abastecimento, count(*)
FROM public.mapa_abastecimento
GROUP BY tipo_abastecimento
ORDER BY 2 DESC;
