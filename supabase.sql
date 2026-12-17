-- Auditoría TI COBIT 2019. Ejecutar en SQL Editor en un proyecto Supabase nuevo.
-- Esquema inicial sin borrados. Si ya existen las tablas, la transacción falla.
-- Para GitHub Pages, importa las cuentas y ejecuta supabase-acceso.sql.
-- Con Express, el servidor puede crear su usuario inicial con ADMIN_PASSWORD.

BEGIN;
SET LOCAL search_path = public, pg_catalog;

-- ----------------------------------------------------------------------------
-- 1. Dominios COBIT 2019 (5)
-- ----------------------------------------------------------------------------
CREATE TABLE dominio (
    codigo      VARCHAR(3)  PRIMARY KEY,
    nombre      VARCHAR(90) NOT NULL,
    tipo        VARCHAR(9)  NOT NULL,
    descripcion VARCHAR(400) NOT NULL,
    CONSTRAINT chk_dominio_codigo CHECK (codigo IN ('EDM','APO','BAI','DSS','MEA')),
    CONSTRAINT chk_dominio_tipo   CHECK (tipo IN ('Gobierno','Gestión')),
    CONSTRAINT chk_dominio_nombre CHECK (char_length(btrim(nombre)) >= 5),
    CONSTRAINT chk_dominio_desc   CHECK (char_length(btrim(descripcion)) >= 20),
    -- EDM es el único dominio de gobierno; el resto son de gestión.
    CONSTRAINT chk_dominio_gobierno CHECK (
        (codigo = 'EDM' AND tipo = 'Gobierno') OR (codigo <> 'EDM' AND tipo = 'Gestión')
    )
);

-- ----------------------------------------------------------------------------
-- 2. Objetivos de gobierno y gestión (40)
-- ----------------------------------------------------------------------------
CREATE TABLE objetivo (
    codigo                  VARCHAR(5)  PRIMARY KEY,
    dominio_codigo          VARCHAR(3)  NOT NULL REFERENCES dominio(codigo) ON UPDATE CASCADE,
    nombre                  VARCHAR(150) NOT NULL,
    descripcion             VARCHAR(500) NOT NULL,
    nivel_objetivo_defecto  SMALLINT    NOT NULL DEFAULT 3,
    CONSTRAINT chk_objetivo_codigo CHECK (codigo ~ '^(EDM|APO|BAI|DSS|MEA)[0-9]{2}$'),
    CONSTRAINT chk_objetivo_dominio CHECK (left(codigo, 3) = dominio_codigo),
    CONSTRAINT chk_objetivo_nivel CHECK (nivel_objetivo_defecto BETWEEN 0 AND 5),
    CONSTRAINT chk_objetivo_nombre CHECK (char_length(btrim(nombre)) >= 5),
    CONSTRAINT chk_objetivo_desc CHECK (char_length(btrim(descripcion)) >= 20),
    -- Rangos oficiales de COBIT 2019: EDM 01-05, APO 01-14, BAI 01-11, DSS 01-06, MEA 01-04.
    CONSTRAINT chk_objetivo_rango CHECK (
        (dominio_codigo = 'EDM' AND codigo BETWEEN 'EDM01' AND 'EDM05') OR
        (dominio_codigo = 'APO' AND codigo BETWEEN 'APO01' AND 'APO14') OR
        (dominio_codigo = 'BAI' AND codigo BETWEEN 'BAI01' AND 'BAI11') OR
        (dominio_codigo = 'DSS' AND codigo BETWEEN 'DSS01' AND 'DSS06') OR
        (dominio_codigo = 'MEA' AND codigo BETWEEN 'MEA01' AND 'MEA04')
    )
);

CREATE INDEX idx_objetivo_dominio ON objetivo(dominio_codigo);

-- ----------------------------------------------------------------------------
-- 3. Sesiones / proyectos de auditoría
--    El auditor líder se guarda separado (nombres, apellidos, cédula) y el
--    nombre completo se conserva en auditor_lider para informes y comodidad.
-- ----------------------------------------------------------------------------
CREATE TABLE auditoria (
    id               BIGSERIAL    PRIMARY KEY,
    codigo           VARCHAR(30)  NOT NULL UNIQUE,
    nombre           VARCHAR(160) NOT NULL,
    empresa          VARCHAR(160) NOT NULL,
    empresa_tipo     VARCHAR(20)  NOT NULL,
    empresa_sector   VARCHAR(120),
    tipo_auditoria   TEXT NOT NULL DEFAULT 'integral',
    objetivos_alcance TEXT[],
    empresa_ruc      VARCHAR(13),
    contrato         JSONB,
    area_auditada    VARCHAR(160) NOT NULL,
    auditor_nombres  VARCHAR(80)  NOT NULL,
    auditor_apellidos VARCHAR(80) NOT NULL,
    auditor_cedula   VARCHAR(10)  NOT NULL,
    auditor_lider    VARCHAR(180) NOT NULL,
    fecha_inicio     DATE         NOT NULL,
    fecha_fin        DATE         NOT NULL,
    estado           VARCHAR(20)  NOT NULL DEFAULT 'Planificación',
    alcance          TEXT         NOT NULL,
    conclusion_ejecutiva TEXT,
    conclusion_tecnica   TEXT,
    eliminado_en     TIMESTAMPTZ,
    creado_en        TIMESTAMPTZ  NOT NULL DEFAULT now(),
    actualizado_en   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT chk_auditoria_codigo CHECK (codigo ~ '^AUD-[0-9]{4}-[A-Z0-9][A-Z0-9-]{1,14}$'),
    CONSTRAINT chk_auditoria_estado CHECK (estado IN ('Planificación','En ejecución','En revisión','Cerrada')),
    CONSTRAINT chk_auditoria_fechas CHECK (fecha_fin >= fecha_inicio),
    CONSTRAINT chk_auditoria_nombre CHECK (char_length(btrim(nombre)) >= 8),
    CONSTRAINT chk_auditoria_area CHECK (char_length(btrim(area_auditada)) >= 4),
    CONSTRAINT chk_auditoria_auditor CHECK (char_length(btrim(auditor_lider)) >= 5),
    CONSTRAINT chk_auditoria_nombres CHECK (char_length(btrim(auditor_nombres)) >= 2),
    CONSTRAINT chk_auditoria_apellidos CHECK (char_length(btrim(auditor_apellidos)) >= 2),
    CONSTRAINT chk_auditoria_cedula CHECK (auditor_cedula ~ '^[0-9]{10}$'),
    CONSTRAINT chk_auditoria_empresa_tipo CHECK (empresa_tipo IN ('Pública','Privada','Mixta','Social y Solidaria')),
    CONSTRAINT chk_auditoria_empresa CHECK (char_length(btrim(empresa)) >= 3),
    CONSTRAINT chk_auditoria_alcance CHECK (char_length(btrim(alcance)) >= 30),
    CONSTRAINT chk_auditoria_conclusion_ejec CHECK (conclusion_ejecutiva IS NULL OR char_length(conclusion_ejecutiva) <= 4000),
    CONSTRAINT chk_auditoria_conclusion_tec CHECK (conclusion_tecnica IS NULL OR char_length(conclusion_tecnica) <= 8000)
);

CREATE INDEX idx_auditoria_estado ON auditoria(estado);
CREATE INDEX idx_auditoria_eliminado ON auditoria(eliminado_en);

-- ----------------------------------------------------------------------------
-- 4. Evaluaciones de capacidad por objetivo y sesión
-- ----------------------------------------------------------------------------
CREATE TABLE evaluacion (
    id               BIGSERIAL   PRIMARY KEY,
    auditoria_id     BIGINT      NOT NULL REFERENCES auditoria(id) ON DELETE CASCADE,
    dominio_codigo   VARCHAR(3)  NOT NULL REFERENCES dominio(codigo) ON UPDATE CASCADE,
    objetivo_codigo  VARCHAR(5)  NOT NULL REFERENCES objetivo(codigo) ON UPDATE CASCADE,
    nivel_actual     SMALLINT    NOT NULL,
    nivel_objetivo   SMALLINT    NOT NULL,
    brecha           SMALLINT    GENERATED ALWAYS AS (nivel_objetivo - nivel_actual) STORED,
    justificacion    TEXT        NOT NULL,
    evidencia        TEXT        NOT NULL,
    evidencia_enlace VARCHAR(500),
    evidencia_archivo VARCHAR(500),
    evidencia_archivo_nombre VARCHAR(255),
    eliminado_en     TIMESTAMPTZ,
    creado_en        TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en   TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_eval_meta CHECK (nivel_actual <= nivel_objetivo OR eliminado_en IS NOT NULL),
    CONSTRAINT chk_eval_niveles CHECK (nivel_actual BETWEEN 0 AND 5 AND nivel_objetivo BETWEEN 0 AND 5),
    CONSTRAINT chk_eval_dominio CHECK (left(objetivo_codigo, 3) = dominio_codigo),
    CONSTRAINT chk_eval_justificacion CHECK (char_length(btrim(justificacion)) >= 20),
    CONSTRAINT chk_eval_evidencia CHECK (char_length(btrim(evidencia)) >= 20),
    CONSTRAINT chk_eval_enlace CHECK (evidencia_enlace IS NULL OR evidencia_enlace ~* '^https?://')
);

-- Un objetivo solo puede estar evaluado una vez mientras no esté eliminado
-- lógicamente (el borrado es lógico, por eso el índice es parcial).
CREATE UNIQUE INDEX uq_evaluacion_objetivo ON evaluacion(auditoria_id, objetivo_codigo)
    WHERE eliminado_en IS NULL;
CREATE INDEX idx_eval_auditoria ON evaluacion(auditoria_id);
CREATE INDEX idx_eval_dominio ON evaluacion(dominio_codigo);
CREATE INDEX idx_eval_eliminado ON evaluacion(eliminado_en);

-- ----------------------------------------------------------------------------
-- 5. Hallazgos (1 por evaluación; obligatorio cuando la brecha es positiva)
-- ----------------------------------------------------------------------------
CREATE TABLE hallazgo (
    id               BIGSERIAL   PRIMARY KEY,
    evaluacion_id    BIGINT      NOT NULL REFERENCES evaluacion(id) ON DELETE CASCADE,
    codigo           VARCHAR(40) NOT NULL,
    titulo           VARCHAR(160) NOT NULL,
    descripcion      TEXT        NOT NULL,
    severidad        VARCHAR(10) NOT NULL,
    impacto          VARCHAR(6)  NOT NULL,
    probabilidad     VARCHAR(6)  NOT NULL,
    evidencia        TEXT        NOT NULL,
    evidencia_enlace VARCHAR(500),
    evidencia_archivo VARCHAR(500),
    evidencia_archivo_nombre VARCHAR(255),
    estado           VARCHAR(15) NOT NULL DEFAULT 'Abierto',
    fecha_deteccion  DATE        NOT NULL DEFAULT CURRENT_DATE,
    eliminado_en     TIMESTAMPTZ,
    creado_en        TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en   TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_hallazgo_severidad   CHECK (severidad IN ('Crítico','Alto','Medio','Bajo')),
    CONSTRAINT chk_hallazgo_impacto     CHECK (impacto IN ('Bajo','Medio','Alto')),
    CONSTRAINT chk_hallazgo_probabilidad CHECK (probabilidad IN ('Bajo','Medio','Alto')),
    CONSTRAINT chk_hallazgo_estado      CHECK (estado IN ('Abierto','En proceso','Cerrado')),
    CONSTRAINT chk_hallazgo_titulo      CHECK (char_length(btrim(titulo)) >= 10),
    CONSTRAINT chk_hallazgo_desc        CHECK (char_length(btrim(descripcion)) >= 30),
    CONSTRAINT chk_hallazgo_evidencia   CHECK (char_length(btrim(evidencia)) >= 20),
    CONSTRAINT chk_hallazgo_enlace CHECK (evidencia_enlace IS NULL OR evidencia_enlace ~* '^https?://'),
    -- Matriz de riesgo 3x3: Bajo=1, Medio=2, Alto=3. Severidad = producto.
    -- 1 -> Bajo | 2 -> Medio | 3,4 -> Alto | 6,9 -> Crítico
    CONSTRAINT chk_hallazgo_matriz_riesgo CHECK (
        (severidad = 'Bajo'    AND impacto = 'Bajo'  AND probabilidad = 'Bajo') OR
        (severidad = 'Medio'   AND impacto = 'Bajo'  AND probabilidad = 'Medio') OR
        (severidad = 'Medio'   AND impacto = 'Medio' AND probabilidad = 'Bajo') OR
        (severidad = 'Alto'    AND impacto = 'Bajo'  AND probabilidad = 'Alto') OR
        (severidad = 'Alto'    AND impacto = 'Alto'  AND probabilidad = 'Bajo') OR
        (severidad = 'Alto'    AND impacto = 'Medio' AND probabilidad = 'Medio') OR
        (severidad = 'Crítico' AND impacto = 'Medio' AND probabilidad = 'Alto') OR
        (severidad = 'Crítico' AND impacto = 'Alto'  AND probabilidad = 'Medio') OR
        (severidad = 'Crítico' AND impacto = 'Alto'  AND probabilidad = 'Alto')
    )
);

CREATE UNIQUE INDEX uq_hallazgo_evaluacion ON hallazgo(evaluacion_id)
    WHERE eliminado_en IS NULL;
CREATE UNIQUE INDEX uq_hallazgo_codigo ON hallazgo(codigo)
    WHERE eliminado_en IS NULL;
CREATE INDEX idx_hallazgo_severidad ON hallazgo(severidad);
CREATE INDEX idx_hallazgo_estado ON hallazgo(estado);
CREATE INDEX idx_hallazgo_eliminado ON hallazgo(eliminado_en);

-- ----------------------------------------------------------------------------
-- 6. Recomendaciones (1 por hallazgo)
-- ----------------------------------------------------------------------------
CREATE TABLE recomendacion (
    id               BIGSERIAL   PRIMARY KEY,
    hallazgo_id      BIGINT      NOT NULL UNIQUE REFERENCES hallazgo(id) ON DELETE CASCADE,
    descripcion      TEXT        NOT NULL,
    responsable      VARCHAR(120) NOT NULL,
    fecha_compromiso DATE        NOT NULL,
    creado_en        TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_reco_desc CHECK (char_length(btrim(descripcion)) >= 30),
    CONSTRAINT chk_reco_responsable CHECK (char_length(btrim(responsable)) >= 5)
);

-- ----------------------------------------------------------------------------
-- 7. Plan de acción (1 por hallazgo)
--    fecha_inicio coincide con la fecha de detección del hallazgo (campo único
--    en la interfaz); se conserva la columna para trazabilidad y reportes.
-- ----------------------------------------------------------------------------
CREATE TABLE plan_accion (
    id             BIGSERIAL   PRIMARY KEY,
    hallazgo_id    BIGINT      NOT NULL UNIQUE REFERENCES hallazgo(id) ON DELETE CASCADE,
    descripcion    TEXT        NOT NULL,
    responsable    VARCHAR(120) NOT NULL,
    fecha_inicio   DATE        NOT NULL,
    fecha_cierre   DATE        NOT NULL,
    estado         VARCHAR(15) NOT NULL DEFAULT 'Pendiente',
    avance         SMALLINT    NOT NULL DEFAULT 0,
    creado_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_plan_estado CHECK (estado IN ('Pendiente','En curso','Completado')),
    CONSTRAINT chk_plan_avance CHECK (avance BETWEEN 0 AND 100),
    CONSTRAINT chk_plan_fechas CHECK (fecha_cierre >= fecha_inicio),
    CONSTRAINT chk_plan_desc CHECK (char_length(btrim(descripcion)) >= 30),
    CONSTRAINT chk_plan_responsable CHECK (char_length(btrim(responsable)) >= 5),
    -- Coherencia estado / avance.
    CONSTRAINT chk_plan_estado_avance CHECK (
        (estado = 'Completado' AND avance = 100) OR
        (estado = 'Pendiente'  AND avance = 0)   OR
        (estado = 'En curso')
    )
);

-- ----------------------------------------------------------------------------
-- 8. Cronograma de la auditoría
-- ----------------------------------------------------------------------------
CREATE TABLE actividad_cronograma (
    id            BIGSERIAL   PRIMARY KEY,
    auditoria_id  BIGINT      NOT NULL REFERENCES auditoria(id) ON DELETE CASCADE,
    fase          VARCHAR(20) NOT NULL,
    actividad     VARCHAR(220) NOT NULL,
    responsable   VARCHAR(180) NOT NULL,
    fecha_inicio  DATE        NOT NULL,
    fecha_fin     DATE        NOT NULL,
    estado        VARCHAR(15) NOT NULL DEFAULT 'Pendiente',
    avance        SMALLINT    NOT NULL DEFAULT 0,
    orden         SMALLINT    NOT NULL DEFAULT 1,
    eliminado_en  TIMESTAMPTZ,
    creado_en     TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_act_fase CHECK (fase IN ('Planificación','Ejecución','Informe','Seguimiento')),
    CONSTRAINT chk_act_estado CHECK (estado IN ('Pendiente','En curso','Completada')),
    CONSTRAINT chk_act_avance CHECK (avance BETWEEN 0 AND 100),
    CONSTRAINT chk_act_fechas CHECK (fecha_fin >= fecha_inicio),
    CONSTRAINT chk_act_nombre CHECK (char_length(btrim(actividad)) >= 8),
    CONSTRAINT chk_act_responsable CHECK (char_length(btrim(responsable)) >= 5),
    CONSTRAINT chk_act_estado_avance CHECK (
        (estado = 'Completada' AND avance = 100) OR
        (estado = 'Pendiente'  AND avance = 0)   OR
        (estado = 'En curso')
    )
);

CREATE INDEX idx_act_auditoria ON actividad_cronograma(auditoria_id, fecha_inicio);
CREATE INDEX idx_act_eliminado ON actividad_cronograma(eliminado_en);

-- ----------------------------------------------------------------------------
-- 9. Historial / bitácora de cambios (quién, qué, cuándo)
-- ----------------------------------------------------------------------------
CREATE TABLE historial (
    id            BIGSERIAL   PRIMARY KEY,
    auditoria_id  BIGINT      REFERENCES auditoria(id) ON DELETE SET NULL,
    entidad       VARCHAR(40) NOT NULL,
    entidad_id    BIGINT,
    accion        VARCHAR(20) NOT NULL,
    descripcion   TEXT        NOT NULL,
    actor_nombre  VARCHAR(180) NOT NULL,
    actor_cedula  VARCHAR(10),
    detalles      JSONB,
    fecha_hora    TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_hist_accion CHECK (accion IN ('Creación','Actualización','Eliminación','Restauración')),
    CONSTRAINT chk_hist_entidad CHECK (char_length(btrim(entidad)) >= 3),
    CONSTRAINT chk_hist_desc CHECK (char_length(btrim(descripcion)) >= 5),
    CONSTRAINT chk_hist_actor CHECK (char_length(btrim(actor_nombre)) >= 3)
);

CREATE INDEX idx_hist_auditoria ON historial(auditoria_id, fecha_hora DESC);
CREATE INDEX idx_hist_fecha ON historial(fecha_hora DESC);

-- ----------------------------------------------------------------------------
-- 10. Usuarios y sesiones de acceso
-- ----------------------------------------------------------------------------
CREATE TABLE usuario (
    id             BIGSERIAL   PRIMARY KEY,
    usuario        VARCHAR(40) NOT NULL UNIQUE,
    nombre         VARCHAR(120) NOT NULL,
    password_hash  TEXT        NOT NULL,
    rol            VARCHAR(20) NOT NULL DEFAULT 'Auditor',
    activo         BOOLEAN     NOT NULL DEFAULT TRUE,
    creado_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_usuario_login CHECK (usuario ~ '^[a-zA-Z0-9._-]{3,40}$'),
    CONSTRAINT chk_usuario_nombre CHECK (char_length(btrim(nombre)) >= 3),
    CONSTRAINT chk_usuario_rol CHECK (rol IN ('Administrador','Auditor'))
);

CREATE TABLE sesion (
    token_hash  CHAR(64)    PRIMARY KEY,
    usuario_id  BIGINT      NOT NULL REFERENCES usuario(id) ON DELETE CASCADE,
    creado_en   TIMESTAMPTZ NOT NULL DEFAULT now(),
    expira_en   TIMESTAMPTZ NOT NULL,
    ultimo_uso  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_sesion_usuario ON sesion(usuario_id);
CREATE INDEX idx_sesion_expira ON sesion(expira_en);

-- ----------------------------------------------------------------------------
-- 11. Funciones y disparadores de integridad temporal
-- ----------------------------------------------------------------------------
CREATE FUNCTION fn_set_actualizado_en() RETURNS TRIGGER AS $$
BEGIN
    NEW.actualizado_en := now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_auditoria_actualizado BEFORE UPDATE ON auditoria
FOR EACH ROW EXECUTE FUNCTION fn_set_actualizado_en();
CREATE TRIGGER trg_usuario_actualizado BEFORE UPDATE ON usuario
FOR EACH ROW EXECUTE FUNCTION fn_set_actualizado_en();
CREATE TRIGGER trg_evaluacion_actualizado BEFORE UPDATE ON evaluacion
FOR EACH ROW EXECUTE FUNCTION fn_set_actualizado_en();
CREATE TRIGGER trg_hallazgo_actualizado BEFORE UPDATE ON hallazgo
FOR EACH ROW EXECUTE FUNCTION fn_set_actualizado_en();
CREATE TRIGGER trg_plan_actualizado BEFORE UPDATE ON plan_accion
FOR EACH ROW EXECUTE FUNCTION fn_set_actualizado_en();

-- El plan no puede empezar ni cerrar antes de que inicie la auditoría,
-- ni cerrar en una fecha pasada.
CREATE FUNCTION fn_validar_plan_accion() RETURNS TRIGGER AS $$
DECLARE
    v_inicio_auditoria DATE;
BEGIN
    SELECT a.fecha_inicio INTO v_inicio_auditoria
    FROM hallazgo h
    JOIN evaluacion e ON e.id = h.evaluacion_id
    JOIN auditoria a ON a.id = e.auditoria_id
    WHERE h.id = NEW.hallazgo_id;

    IF v_inicio_auditoria IS NULL THEN
        RAISE EXCEPTION 'PLAN_HALLAZGO_INEXISTENTE'
            USING ERRCODE = '23503';
    END IF;

    IF NEW.fecha_inicio < v_inicio_auditoria THEN
        RAISE EXCEPTION 'PLAN_INICIO_ANTES_AUDITORIA'
            USING ERRCODE = '23514';
    END IF;

    IF NEW.fecha_cierre < v_inicio_auditoria THEN
        RAISE EXCEPTION 'PLAN_CIERRE_ANTES_AUDITORIA'
            USING ERRCODE = '23514';
    END IF;

    IF NEW.fecha_cierre < CURRENT_DATE
       AND (TG_OP = 'INSERT' OR NEW.fecha_cierre IS DISTINCT FROM OLD.fecha_cierre) THEN
        RAISE EXCEPTION 'PLAN_CIERRE_EN_PASADO'
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_plan_fechas BEFORE INSERT OR UPDATE ON plan_accion
FOR EACH ROW EXECUTE FUNCTION fn_validar_plan_accion();

-- Las actividades del cronograma deben vivir dentro del periodo de la auditoría.
CREATE FUNCTION fn_validar_actividad() RETURNS TRIGGER AS $$
DECLARE
    v_inicio DATE;
    v_fin DATE;
BEGIN
    SELECT fecha_inicio, fecha_fin INTO v_inicio, v_fin
    FROM auditoria WHERE id = NEW.auditoria_id;

    IF v_inicio IS NULL THEN
        RAISE EXCEPTION 'ACT_AUDITORIA_INEXISTENTE' USING ERRCODE = '23503';
    END IF;

    IF NEW.fecha_inicio < v_inicio OR NEW.fecha_fin > v_fin THEN
        RAISE EXCEPTION 'ACT_FUERA_PERIODO_AUDITORIA' USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_act_fechas BEFORE INSERT OR UPDATE ON actividad_cronograma
FOR EACH ROW EXECUTE FUNCTION fn_validar_actividad();

-- ----------------------------------------------------------------------------
-- 12. Datos semilla: 5 dominios y 40 objetivos COBIT 2019
-- ----------------------------------------------------------------------------
INSERT INTO dominio (codigo, nombre, tipo, descripcion) VALUES
('EDM','Evaluar, Dirigir y Monitorear','Gobierno','Dominio de gobierno. Establece el marco de gobernanza, la entrega de beneficios, la optimización del riesgo y de los recursos, y la transparencia con las partes interesadas.'),
('APO','Alinear, Planificar y Organizar','Gestión','Dominio de gestión. Cubre la estrategia, la arquitectura, la innovación, la cartera, el presupuesto, los recursos humanos, los proveedores, la calidad, el riesgo, la seguridad y los datos.'),
('BAI','Construir, Adquirir e Implementar','Gestión','Dominio de gestión. Cubre programas, requisitos, soluciones, disponibilidad, cambios organizativos y de TI, conocimiento, activos, configuración y proyectos.'),
('DSS','Entregar, Dar Servicio y Soporte','Gestión','Dominio de gestión. Cubre operaciones, peticiones e incidentes, problemas, continuidad, servicios de seguridad y controles de procesos de negocio.'),
('MEA','Monitorear, Evaluar y Valorar','Gestión','Dominio de gestión. Cubre el seguimiento del desempeño y la conformidad, el sistema de control interno, el cumplimiento externo y el aseguramiento.');

INSERT INTO objetivo (codigo, dominio_codigo, nombre, descripcion, nivel_objetivo_defecto) VALUES
('EDM01','EDM','Asegurar el establecimiento y mantenimiento del marco de gobierno','Garantizar que el sistema de gobierno de TI se define, implementa y mantiene con principios, estructuras y procesos claros.',4),
('EDM02','EDM','Asegurar la entrega de beneficios','Garantizar que TI entrega los beneficios esperados de forma costo-efectiva y alineada con los objetivos del negocio.',4),
('EDM03','EDM','Asegurar la optimización del riesgo','Garantizar que el apetito y la tolerancia al riesgo de TI se identifican, gestionan y comunican de forma efectiva.',4),
('EDM04','EDM','Asegurar la optimización de los recursos','Garantizar que los recursos de TI se asignan, utilizan y optimizan de acuerdo con las prioridades de la organización.',3),
('EDM05','EDM','Asegurar la participación de las partes interesadas','Garantizar la transparencia, la comunicación y la rendición de cuentas ante las partes interesadas.',3),
('APO01','APO','Gestionar el marco de gestión de TI','Definir y mantener el marco de gestión de TI alineado con el gobierno corporativo y con COBIT.',4),
('APO02','APO','Gestionar la estrategia','Definir la estrategia de TI y su alineamiento con los objetivos estratégicos del negocio.',4),
('APO03','APO','Gestionar la arquitectura empresarial','Establecer y mantener una arquitectura empresarial que integre procesos, datos, aplicaciones y tecnología.',3),
('APO04','APO','Gestionar la innovación','Identificar oportunidades de innovación y evaluar su viabilidad para generar valor.',3),
('APO05','APO','Gestionar la cartera','Gestionar la cartera de programas y servicios para maximizar el valor de la inversión en TI.',3),
('APO06','APO','Gestionar el presupuesto y los costes','Planificar, controlar y optimizar el presupuesto y los costes de TI.',3),
('APO07','APO','Gestionar los recursos humanos','Asegurar la disponibilidad de personal competente y motivado para ejecutar la estrategia de TI.',3),
('APO08','APO','Gestionar las relaciones','Gestionar las relaciones entre TI y las partes interesadas para alinear expectativas y servicios.',3),
('APO09','APO','Gestionar los acuerdos de servicio','Definir, acordar y monitorear los servicios de TI y los niveles de servicio comprometidos.',3),
('APO10','APO','Gestionar los proveedores','Gestionar el ciclo de vida de los proveedores y los riesgos asociados a terceros.',3),
('APO11','APO','Gestionar la calidad','Definir y mantener estándares de calidad y procesos de mejora continua.',3),
('APO12','APO','Gestionar el riesgo','Identificar, evaluar, mitigar y monitorear el riesgo de TI de forma integrada con el riesgo corporativo.',4),
('APO13','APO','Gestionar la seguridad','Definir, operar y monitorear un sistema de gestión de seguridad de la información.',5),
('APO14','APO','Gestionar los datos','Gestionar los datos como activo: calidad, linaje, seguridad y ciclo de vida.',3),
('BAI01','BAI','Gestionar los programas','Gestionar los programas de forma coordinada para entregar beneficios alineados con la estrategia.',3),
('BAI02','BAI','Gestionar la definición de requisitos','Identificar y priorizar requisitos funcionales y no funcionales antes de construir soluciones.',3),
('BAI03','BAI','Gestionar la identificación y construcción de soluciones','Diseñar, construir y probar soluciones que cumplan los requisitos aprobados.',3),
('BAI04','BAI','Gestionar la disponibilidad y la capacidad','Asegurar la disponibilidad y capacidad de los servicios de TI frente a la demanda actual y futura.',3),
('BAI05','BAI','Gestionar el cambio organizativo','Gestionar el impacto humano y organizacional de los cambios en TI.',3),
('BAI06','BAI','Gestionar los cambios de TI','Gestionar los cambios de TI de forma controlada, incluyendo cambios de emergencia.',4),
('BAI07','BAI','Gestionar la aceptación y transición de los cambios de TI','Aceptar y poner en producción los cambios con pruebas y transición controladas.',4),
('BAI08','BAI','Gestionar el conocimiento','Mantener el conocimiento disponible y compartido para apoyar la operación y la toma de decisiones.',3),
('BAI09','BAI','Gestionar los activos','Gestionar el ciclo de vida de los activos de TI y su valor para la organización.',3),
('BAI10','BAI','Gestionar la configuración','Establecer y mantener la línea base de configuración y su trazabilidad.',4),
('BAI11','BAI','Gestionar los proyectos','Gestionar los proyectos de TI con alcance, plazo, costo y riesgos controlados.',3),
('DSS01','DSS','Gestionar las operaciones','Coordinar y ejecutar las actividades operativas de TI de forma efectiva.',4),
('DSS02','DSS','Gestionar las peticiones de servicio y los incidentes','Atender peticiones e incidentes con tiempos de respuesta acordados.',4),
('DSS03','DSS','Gestionar los problemas','Identificar y eliminar las causas raíz de los incidentes recurrentes.',3),
('DSS04','DSS','Gestionar la continuidad','Asegurar la continuidad de los servicios críticos ante eventos disruptivos.',4),
('DSS05','DSS','Gestionar los servicios de seguridad','Proteger la información y los activos mediante controles de seguridad operativos.',5),
('DSS06','DSS','Gestionar los controles de los procesos de negocio','Asegurar que los controles de los procesos de negocio soportados por TI son efectivos.',3),
('MEA01','MEA','Gestionar el seguimiento del desempeño y la conformidad','Monitorear el desempeño de TI y su conformidad con metas y acuerdos.',4),
('MEA02','MEA','Gestionar el sistema de control interno','Evaluar y mejorar la eficacia del sistema de control interno de TI.',4),
('MEA03','MEA','Gestionar el cumplimiento de los requisitos externos','Cumplir leyes, regulaciones y requisitos contractuales aplicables a TI.',5),
('MEA04','MEA','Gestionar el aseguramiento','Planificar y ejecutar el aseguramiento independiente sobre los procesos de TI.',4);

-- Evidencias binarias persistentes.
CREATE TABLE evidencia_adjunto (
    archivo TEXT PRIMARY KEY,
    nombre_original VARCHAR(255) NOT NULL,
    contenido BYTEA NOT NULL
);

-- Express se conecta con el usuario PostgreSQL del proyecto.
-- Cierra el acceso directo desde los roles de la API de Supabase.
ALTER TABLE public.dominio ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.objetivo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auditoria ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.evaluacion ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hallazgo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recomendacion ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plan_accion ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.actividad_cronograma ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.historial ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usuario ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sesion ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.evidencia_adjunto ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE
    public.dominio,
    public.objetivo,
    public.auditoria,
    public.evaluacion,
    public.hallazgo,
    public.recomendacion,
    public.plan_accion,
    public.actividad_cronograma,
    public.historial,
    public.usuario,
    public.sesion,
    public.evidencia_adjunto
FROM PUBLIC, anon, authenticated;

REVOKE ALL PRIVILEGES ON SEQUENCE
    public.auditoria_id_seq,
    public.evaluacion_id_seq,
    public.hallazgo_id_seq,
    public.recomendacion_id_seq,
    public.plan_accion_id_seq,
    public.actividad_cronograma_id_seq,
    public.historial_id_seq,
    public.usuario_id_seq
FROM PUBLIC, anon, authenticated;

REVOKE ALL PRIVILEGES ON FUNCTION
    public.fn_set_actualizado_en(),
    public.fn_validar_plan_accion(),
    public.fn_validar_actividad()
FROM PUBLIC, anon, authenticated;

COMMIT;
