-- Saída de estoque para SETORES (cozinha, limpeza, lavagem...).
--
-- IMPORTANTE: a tabela public.setores JÁ EXISTE no banco (id uuid, coluna
-- nome_setor) e é compartilhada com o RH — funcionarios.setor_id aponta para ela.
-- Este arquivo NÃO recria nem altera a estrutura dessa tabela: apenas passa a
-- usá-la como destino das saídas de estoque.
--
-- Execute uma ETAPA por vez, na ordem.

-- ============================================================
-- ETAPA 1: destino "setor" nas movimentações + leitura do cadastro
-- ============================================================

ALTER TABLE public.movimentacoes_estoque
  ADD COLUMN IF NOT EXISTS setor_id uuid REFERENCES public.setores (id) ON DELETE RESTRICT;

-- Uma movimentação não pode apontar para OS e setor ao mesmo tempo.
ALTER TABLE public.movimentacoes_estoque
  DROP CONSTRAINT IF EXISTS movimentacoes_estoque_destino_check;
ALTER TABLE public.movimentacoes_estoque
  ADD CONSTRAINT movimentacoes_estoque_destino_check
  CHECK (NOT (ordem_servico_id IS NOT NULL AND setor_id IS NOT NULL));

CREATE INDEX IF NOT EXISTS movimentos_setor_idx
  ON public.movimentacoes_estoque (setor_id);

-- A tentativa anterior deixou uma policy restritiva (só admin/manutenção) na
-- tabela compartilhada de setores, além de habilitar RLS nela. Substituímos por
-- uma policy de leitura para qualquer usuário logado, e devolvemos os grants
-- padrão, para não quebrar o RH.
DROP POLICY IF EXISTS setores_manutencao_select ON public.setores;
DROP POLICY IF EXISTS setores_leitura_authenticated ON public.setores;
CREATE POLICY setores_leitura_authenticated ON public.setores
  FOR SELECT TO authenticated
  USING (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.setores TO authenticated;

-- (OPCIONAL) Se o cadastro estiver totalmente vazio, cria alguns setores padrão.
-- Só insere quando não há nenhum registro, para não poluir o cadastro do RH.
INSERT INTO public.setores (nome_setor)
SELECT nome FROM (VALUES ('Cozinha'), ('Limpeza'), ('Lavagem')) AS t(nome)
WHERE NOT EXISTS (SELECT 1 FROM public.setores);

-- ============================================================
-- ETAPA 2: cadastro de setor (admin)
-- ============================================================

CREATE OR REPLACE FUNCTION public.criar_setor(p_nome text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role text;
  v_id uuid;
  v_nome text;
BEGIN
  SELECT role INTO v_role
  FROM public.profiles
  WHERE id = auth.uid();

  IF COALESCE(v_role, '') <> 'admin' THEN
    RAISE EXCEPTION 'Somente administradores podem cadastrar setores';
  END IF;

  v_nome := NULLIF(trim(p_nome), '');
  IF v_nome IS NULL THEN
    RAISE EXCEPTION 'Informe o nome do setor';
  END IF;

  -- nome_setor não tem restrição de unicidade: evitamos duplicar na mão.
  SELECT id INTO v_id
  FROM public.setores
  WHERE lower(trim(nome_setor)) = lower(v_nome)
  LIMIT 1;

  IF v_id IS NULL THEN
    INSERT INTO public.setores (nome_setor)
    VALUES (v_nome)
    RETURNING id INTO v_id;
  END IF;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.criar_setor(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.criar_setor(text) TO authenticated;

-- ============================================================
-- ETAPA 3: RPC de saída para setor
-- ============================================================

CREATE OR REPLACE FUNCTION public.registrar_saida_estoque_setor(
  p_setor_id uuid,
  p_itens jsonb,
  p_observacao text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role text;
  v_setor text;
  v_saldo numeric(12, 3);
  v_custo_medio numeric(14, 4);
  v_item record;
  v_obs text;
  v_motivo text;
BEGIN
  SELECT role INTO v_role
  FROM public.profiles
  WHERE id = auth.uid();

  IF COALESCE(v_role, '') NOT IN ('admin', 'manutencao') THEN
    RAISE EXCEPTION 'Sem permissão para registrar saída de estoque';
  END IF;
  IF COALESCE(jsonb_typeof(p_itens), '') <> 'array' OR jsonb_array_length(p_itens) = 0 THEN
    RAISE EXCEPTION 'Informe pelo menos um item para dar saída';
  END IF;

  SELECT COALESCE(NULLIF(trim(nome_setor), ''), 'Sem nome') INTO v_setor
  FROM public.setores
  WHERE id = p_setor_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Setor não encontrado';
  END IF;

  v_obs := NULLIF(trim(COALESCE(p_observacao, '')), '');

  FOR v_item IN
    SELECT (item->>'peca_id')::bigint AS peca_id,
           sum((item->>'quantidade')::numeric) AS quantidade
    FROM jsonb_array_elements(p_itens) AS item
    GROUP BY (item->>'peca_id')::bigint
    ORDER BY (item->>'peca_id')::bigint
  LOOP
    IF v_item.quantidade IS NULL OR v_item.quantidade <= 0 THEN
      RAISE EXCEPTION 'Quantidade de item inválida';
    END IF;

    SELECT saldo_estoque, custo_medio
    INTO v_saldo, v_custo_medio
    FROM public.pecas
    WHERE id = v_item.peca_id AND ativo
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Item % não encontrado ou inativo', v_item.peca_id;
    END IF;
    IF v_saldo < v_item.quantidade THEN
      RAISE EXCEPTION 'Estoque insuficiente para o item % (saldo: %, solicitado: %)',
        v_item.peca_id, v_saldo, v_item.quantidade;
    END IF;

    UPDATE public.pecas
    SET saldo_estoque = saldo_estoque - v_item.quantidade,
        updated_at = now()
    WHERE id = v_item.peca_id;

    v_motivo := 'Saída para o setor ' || v_setor
      || CASE WHEN v_obs IS NULL THEN '' ELSE ' — ' || v_obs END;

    INSERT INTO public.movimentacoes_estoque (
      peca_id, tipo, quantidade, custo_unitario, setor_id, usuario_id, observacao
    ) VALUES (
      v_item.peca_id, 'saida', v_item.quantidade, v_custo_medio,
      p_setor_id, auth.uid(), v_motivo
    );
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.registrar_saida_estoque_setor(uuid, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registrar_saida_estoque_setor(uuid, jsonb, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
