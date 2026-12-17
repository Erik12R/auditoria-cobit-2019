-- Ejecutar después de supabase.sql, también si el esquema ya estaba instalado.
BEGIN;

CREATE TABLE IF NOT EXISTS public.intento_login (
    usuario_id BIGINT PRIMARY KEY REFERENCES public.usuario(id) ON DELETE CASCADE,
    cantidad   SMALLINT NOT NULL CHECK (cantidad > 0),
    vence_en   TIMESTAMPTZ NOT NULL
);

ALTER TABLE public.intento_login ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.intento_login FROM PUBLIC, anon, authenticated;

COMMIT;
