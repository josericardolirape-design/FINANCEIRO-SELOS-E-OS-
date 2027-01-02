-- =============================================================================
-- Tabela: public.auditoria_os (Supabase / PostgreSQL)
-- Objetivo: Armazenamento híbrido leve e multi-máquina da auditoria
--           pré-execução (apenas dados estruturados extraídos — sem PDF/Excel).
-- Chave única: (user_id, cpf) para upsert idempotente sem duplicação.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.auditoria_os (
  user_id               UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  cpf                   CHAR(11) NOT NULL CHECK (cpf ~ '^[0-9]{11}$'),
  selo                  TEXT NOT NULL DEFAULT '',
  laudo                 TEXT NOT NULL DEFAULT '',
  titular               TEXT NOT NULL DEFAULT '',
  poligonal             TEXT NOT NULL DEFAULT '',
  municipio             TEXT NOT NULL DEFAULT '',
  par_tipo              TEXT NOT NULL DEFAULT 'SO_PDF'
                        CHECK (par_tipo IN ('PAR_COMPLETO', 'SO_PDF', 'SO_EXCEL')),
  valor_excel           NUMERIC(12, 2),
  valor_pdf             NUMERIC(12, 2),
  diferenca             NUMERIC(12, 2) NOT NULL DEFAULT 0,
  valor_pago            NUMERIC(12, 2),
  teto_padrao           NUMERIC(12, 2) NOT NULL DEFAULT 16200,
  status_semaforo       TEXT NOT NULL DEFAULT 'AMARELO'
                        CHECK (status_semaforo IN ('VERDE', 'VERMELHO', 'AMARELO')),
  status_label          TEXT NOT NULL DEFAULT '',
  motivo_alerta         TEXT NOT NULL DEFAULT '',
  observacoes_pdf       TEXT NOT NULL DEFAULT '',
  divergencias_unitario INTEGER NOT NULL DEFAULT 0 CHECK (divergencias_unitario >= 0),
  servicos_faltantes    TEXT[] NOT NULL DEFAULT '{}',
  sinapi_resumo         JSONB NOT NULL DEFAULT '[]'::jsonb,
  grupos_basicos        JSONB NOT NULL DEFAULT '[]'::jsonb,
  content_hash          TEXT NOT NULL DEFAULT '',
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, cpf)
);

-- Índices para filtros executivos rápidos
CREATE INDEX IF NOT EXISTS idx_auditoria_os_status
  ON public.auditoria_os (user_id, status_semaforo);
CREATE INDEX IF NOT EXISTS idx_auditoria_os_selo
  ON public.auditoria_os (user_id, selo);
CREATE INDEX IF NOT EXISTS idx_auditoria_os_updated
  ON public.auditoria_os (user_id, updated_at DESC);

-- Atualização automática de updated_at em cada upsert
CREATE OR REPLACE FUNCTION public.set_auditoria_os_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_auditoria_os_updated_at ON public.auditoria_os;
CREATE TRIGGER trg_auditoria_os_updated_at
  BEFORE UPDATE ON public.auditoria_os
  FOR EACH ROW
  EXECUTE FUNCTION public.set_auditoria_os_updated_at();

-- Segurança por linha (RLS): cada usuário acessa apenas seus próprios registros
ALTER TABLE public.auditoria_os ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "auditoria_os_select_own" ON public.auditoria_os;
CREATE POLICY "auditoria_os_select_own"
  ON public.auditoria_os FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "auditoria_os_insert_own" ON public.auditoria_os;
CREATE POLICY "auditoria_os_insert_own"
  ON public.auditoria_os FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "auditoria_os_update_own" ON public.auditoria_os;
CREATE POLICY "auditoria_os_update_own"
  ON public.auditoria_os FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "auditoria_os_delete_own" ON public.auditoria_os;
CREATE POLICY "auditoria_os_delete_own"
  ON public.auditoria_os FOR DELETE
  USING (auth.uid() = user_id);

-- Exemplo de UPSERT (reprocessar lote atualiza sem duplicar pelo CPF):
-- INSERT INTO public.auditoria_os (
--   user_id, cpf, selo, laudo, titular, par_tipo,
--   valor_excel, valor_pdf, diferenca, teto_padrao,
--   status_semaforo, status_label, motivo_alerta, observacoes_pdf
-- ) VALUES (
--   auth.uid(), '07944015464', 'A01', 'L-101', 'Maria Silva', 'PAR_COMPLETO',
--   15800.00, 15800.00, 0.00, 16200.00,
--   'VERDE', 'DENTRO DO ORÇAMENTO', 'OK', ''
-- )
-- ON CONFLICT (user_id, cpf) DO UPDATE SET
--   selo = EXCLUDED.selo,
--   laudo = EXCLUDED.laudo,
--   titular = EXCLUDED.titular,
--   par_tipo = EXCLUDED.par_tipo,
--   valor_excel = EXCLUDED.valor_excel,
--   valor_pdf = EXCLUDED.valor_pdf,
--   diferenca = EXCLUDED.diferenca,
--   teto_padrao = EXCLUDED.teto_padrao,
--   status_semaforo = EXCLUDED.status_semaforo,
--   status_label = EXCLUDED.status_label,
--   motivo_alerta = EXCLUDED.motivo_alerta,
--   observacoes_pdf = EXCLUDED.observacoes_pdf,
--   updated_at = now();
