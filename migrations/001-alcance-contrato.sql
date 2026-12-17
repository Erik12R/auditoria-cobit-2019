-- Actualización no destructiva. Las auditorías anteriores conservan sus 40
-- objetivos. El RUC y la aceptación quedan pendientes hasta formalizar el contrato.
ALTER TABLE auditoria
  ADD COLUMN IF NOT EXISTS tipo_auditoria text NOT NULL DEFAULT 'integral',
  ADD COLUMN IF NOT EXISTS objetivos_alcance text[],
  ADD COLUMN IF NOT EXISTS empresa_ruc varchar(13),
  ADD COLUMN IF NOT EXISTS contrato jsonb;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='evaluacion'::regclass AND conname='chk_eval_meta') THEN
    ALTER TABLE evaluacion ADD CONSTRAINT chk_eval_meta
      CHECK (nivel_actual <= nivel_objetivo OR eliminado_en IS NOT NULL) NOT VALID;
  END IF;
END $$;
