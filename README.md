# Auditoría de TI · COBIT 2019

Aplicación web completa para planificar, registrar y reportar auditorías de TI basadas en **COBIT 2019**. Incluye evaluación de capacidad de los **40 objetivos** de gobierno y gestión, hallazgos con matriz de riesgo, recomendaciones, planes de acción, cronograma, indicadores en tiempo real e informes ejecutivo y técnico.

**Supabase** gestiona el inicio de sesión y guarda las auditorías, las evidencias y el historial. La web publicada en GitHub Pages y la web iniciada desde la red local usan el mismo proyecto de Supabase.

---

## Stack

| Capa | Tecnología |
|---|---|
| Frontend | HTML5 semántico, CSS3 (Grid/Flexbox, variables, transiciones), JavaScript ES6+ con `fetch`/`async-await` |
| Backend | Supabase Edge Functions con Express 4 |
| Base de datos | PostgreSQL alojado en Supabase |
| Pruebas | `node:test` + `embedded-postgres` (PostgreSQL real y efímero) |

## Funcionalidades

- **Inicio de sesión con correo y contraseña:** Supabase Auth valida la cuenta y la API valida su sesión para cada operación.
- **5 dominios COBIT 2019** → 40 objetivos: EDM (5), APO (14), BAI (11), DSS (6), MEA (4).
- Selección en cascada: al elegir un dominio, el formulario muestra únicamente sus objetivos.
- **Auditoría guiada:** el código `AUD-AAAA-NNN` se genera automáticamente; se registran nombres, apellidos y cédula del auditor líder (validación real del dígito verificador ecuatoriano).
- **Empresa auditada desde catálogo:** más de 40 organizaciones reales del Ecuador; al seleccionar una se autocompletan su **tipo** (pública, privada, mixta, social y solidaria) y su **sector**.
- **Fechas controladas:** se excluyen fines de semana y feriados nacionales de Ecuador. El inicio se elige entre hoy y los próximos tres meses. El fin mínimo se calcula según el tipo y se puede ampliar.
- Evaluaciones de capacidad 0–5 con brecha calculada en la base de datos.
- **Evidencia de auditoría:** un solo bloque por evaluación con descripción, enlace opcional y adjunto opcional de hasta 5 MB. Si hay brecha, el hallazgo comparte la evidencia y la ruta del archivo. Los respaldos independientes guardados anteriormente se conservan.
- Regla de integridad: toda brecha positiva exige hallazgo, recomendación y plan de acción con fecha futura.
- El bloque de hallazgo/recomendación/plan **solo se muestra cuando existe brecha positiva**; el responsable se autocompleta con el auditor de la sesión.
- El nivel actual puede igualar la meta y en ese caso se bloquea el hallazgo de incumplimiento. Se rechazan los niveles superiores a la meta.
- Severidad derivada de la matriz **Impacto × Probabilidad** (Bajo=1, Medio=2, Alto=3); el campo es de solo lectura.
- Prevención de objetivos duplicados por auditoría (índice único parcial que ignora registros eliminados).
- **Cronograma primero:** sin al menos una actividad no se pueden registrar evaluaciones. El calendario muestra los feriados por mes y permite consultar el año completo incluso antes de crear una auditoría.
- **Avance derivado del estado:** Completado/Completada ⇒ 100 %, Pendiente ⇒ 0 %; solo "En curso" admite un porcentaje manual.
- Panel con KPI en tiempo real: capacidad promedio, hallazgos críticos abiertos, cumplimiento y planes.
- Barras dinámicas de capacidad actual vs. meta por dominio, dona de severidades y avance de planes.
- Matriz COBIT con filtros por dominio/estado, búsqueda en vivo y acciones de edición/eliminación.
- Hallazgos en acordeón con recomendación y plan; actualización de avance con validación.
- Informes ejecutivo y técnico generados desde la API, con **impresión/PDF y exportación a Excel**.
- **Eliminación lógica y restauración:** auditorías, evaluaciones, hallazgos y actividades se marcan como eliminados y pueden recuperarse.
- **Historial (bitácora):** cada creación, actualización, eliminación y restauración queda registrada con la persona responsable y la fecha/hora exacta.
- Tema claro/oscuro, notificaciones toast y mensajes de validación junto a cada campo y foco en el primer error.

## Alcance y contrato

En **Nueva auditoría**, elija el tipo y revise los códigos propuestos. **Ajustar selección** permite personalizar el alcance dentro de los límites indicados. La matriz, las evaluaciones, los indicadores y los informes usan la selección guardada.

| Tipo | Objetivos iniciales | Rango | Plazo mínimo |
|---|---:|---:|---|
| Diagnóstico rápido | 8 | 5–10 | 8 días hábiles |
| Controles generales de TI | 6 | 6–8 | 10 días hábiles |
| Seguridad y riesgos | 8 | 6–9 | 20 días hábiles |
| Cumplimiento normativo | 5 | 4–7 | 30 días hábiles |
| Gobierno corporativo | 7 | 5–7 | 10 días hábiles |
| Integral | 40 | 40 | 3 meses calendario |

Los mínimos son estimaciones de planificación de la aplicación. Se cuenta el día hábil inicial y se descuentan fines de semana y feriados en los plazos por jornadas. Para el diagnóstico se redondean 60 horas a ocho jornadas de ocho horas. En la integral se toma el aniversario de tres meses o el siguiente día hábil. Al editar se deben mantener las evaluaciones activas dentro del alcance.

Al elegir una empresa, el formulario muestra el RUC del catálogo y la API comprueba que corresponda a esa entidad. Las referencias públicas de cada número están en `public/empresas.js`.

Revise el contrato y marque personalmente la casilla de tratamiento de datos. El servidor registra el texto vigente, su versión, la cuenta autenticada y la fecha. Los cambios en el contenido requieren una nueva aceptación. Abra **Informes → Contrato de auditoría** y pulse **Imprimir contrato / PDF**. El documento en A4 incluye lugar y fecha, datos del representante y líneas de firma para ambas partes. La plantilla y el registro de aceptación no acreditan por sí solos la firma de las partes. Para un encargo real, revise las condiciones con la organización y tenga en cuenta las [orientaciones de la Superintendencia de Protección de Datos Personales](https://www.spdp.gob.ec/docs/consultas-absueltas/2025-2/oficio-n-spdp-ird-2025-0090-o/).

Para crear una auditoría por API, envíe `tipo_auditoria` (`diagnostico`, `itgc`, `seguridad`, `cumplimiento`, `gobierno` o `integral`), `empresa_ruc` como texto y `acepta_datos` como booleano verdadero, junto con los demás datos de la auditoría. Si se omiten `objetivos_alcance` o `fecha_fin`, se toman los objetivos propuestos o el fin mínimo respectivamente.

## Configuración y publicación

1. En un proyecto nuevo, ejecuta [supabase.sql](supabase.sql) en **SQL Editor**. En un proyecto donde el esquema ya está instalado, pasa al siguiente paso.
2. En **Authentication → Users**, crea o confirma las cuentas con correo y contraseña. Desactiva **Allow new users to sign up** en la configuración de Auth.
3. Copia [`.env.example`](.env.example) a `.env`. Completa `SUPABASE_URL` y una clave pública, `SUPABASE_PUBLISHABLE_KEY` o `SUPABASE_ANON_KEY`. Ejecuta `npm run configurar:supabase` para generar `supabase-publicacion.json`.
4. Con Node.js 22 o superior, ejecuta `npm ci --omit=dev`. Inicia sesión con `npx supabase@3.4.0 login` y ejecuta `npm run publicar:supabase` para empaquetar, desplegar y verificar la API. [Guía de Edge Functions](https://supabase.com/docs/guides/functions/deploy)
5. Sube los cambios de la web a la rama `main`. GitHub Pages sirve la web desde la raíz del repositorio. [Abrir Auditoría COBIT 2019](https://erik12r.github.io/auditoria-cobit-2019/)

El navegador usa la clave pública. La función `cobit` recibe de Supabase su conexión privada mediante `SUPABASE_DB_URL`. [Variables de Edge Functions](https://supabase.com/docs/guides/functions/secrets)

## Abrir desde el equipo, la red local o Tailscale

Ejecuta `npm start` o abre `iniciar.bat` en Windows. El servidor web usa el proyecto configurado en `.env` y muestra el enlace local y las IP disponibles. Usa `HOST=127.0.0.1` para limitar la escucha a tu equipo o `HOST=0.0.0.0` para abrir el enlace desde otros dispositivos.

Con Tailscale puedes abrir el enlace por la IP de la VPN. `npm run publicar:tailscale` publica además un enlace HTTPS temporal con Funnel. Mantén la terminal abierta mientras quieras ofrecer ese enlace.

## Pruebas

```bash
npm ci
npm test
```

La suite usa una base temporal y aislada con el esquema de Supabase, y simula la identidad que Supabase Auth entrega a la API. Las pruebas se ejecutan sin usar los datos de tu proyecto.

## Estructura del proyecto

| Ruta | Función |
|---|---|
| `public/` | Pantallas, calendario, estilos e informes Excel |
| `server.js` | Validaciones, consultas e informes de la API |
| `supabase/functions/cobit/` | Función desplegada y verificación de sesiones |
| `supabase.sql` | Esquema inicial, reglas y catálogo COBIT |
| `scripts/servir.js` | Servidor web para el equipo y la red local |
| `scripts/publicar-supabase.js` | Empaquetado y despliegue de la función |

## Modelo de datos

| Tabla | Propósito |
|---|---|
| `dominio` | 5 dominios COBIT: EDM, APO, BAI, DSS, MEA |
| `objetivo` | 40 objetivos de gobierno y gestión |
| `auditoria` | Sesión/proyecto de auditoría (empresa, tipo, sector y datos del auditor) |
| `evaluacion` | Capacidad actual y objetivo por objetivo, con evidencia y adjunto |
| `hallazgo` | Hallazgo vinculado a la evidencia de la evaluación con brecha |
| `recomendacion` | Recomendación del hallazgo (1:1) |
| `plan_accion` | Plan de acción del hallazgo (1:1) |
| `actividad_cronograma` | Actividades planificadas de la auditoría |
| `historial` | Bitácora de cambios con entidad, acción, actor y fecha/hora |
| `evidencia_adjunto` | Contenido de los archivos adjuntos de las evaluaciones |

Restricciones destacadas:

- Claves primarias y foráneas con `ON DELETE CASCADE` donde corresponde.
- `CHECK` para dominios, tipos de empresa, estados, niveles 0–5, avance 0–100 y coherencia estado/avance.
- Índices únicos **parciales** (`WHERE eliminado_en IS NULL`) para evitar duplicados solo entre registros activos.
- `UNIQUE (hallazgo_id)` en recomendación y plan.
- Columnas generadas: `evaluacion.brecha = nivel_objetivo - nivel_actual`.
- Columnas `eliminado_en` para eliminación lógica de auditorías, evaluaciones, hallazgos y actividades.
- Triggers que actualizan `actualizado_en` y validan fechas de planes y cronograma.
- Trigger que impide cambiar el objetivo/dominio de una evaluación.

## Reglas de negocio principales

1. **Jerarquía COBIT:** un objetivo solo puede registrarse en su dominio; el servidor rechaza combinaciones inválidas.
2. **Cronograma primero:** no se puede evaluar ningún objetivo hasta registrar al menos una actividad; las actividades se ubican en días hábiles (sábados y domingos se reprograman).
3. **Brecha positiva:** exige título, descripción, impacto, probabilidad, severidad, fecha de detección, recomendación y plan. El hallazgo reutiliza la evidencia registrada arriba.
4. El nivel actual debe ser menor o igual al objetivo. Si es igual, la brecha es cero y no admite hallazgos de incumplimiento. Si ya existía uno, primero debe eliminarse.
5. **Severidad coherente:** el servidor recalcula la severidad esperada y rechaza cualquier combinación inconsistente.
6. **Fechas:** el navegador y la API rechazan fechas que caen en feriados nacionales. En el cronograma, las fechas de fin de semana pasan al siguiente día hábil. Los periodos pueden cruzar un feriado y el calendario omite ese día. Al crear una auditoría o cambiar su inicio, la fecha debe estar entre hoy y los próximos 3 meses. Al editar se puede conservar la fecha original. El plazo mínimo depende del tipo y se puede ampliar sin tope superior. La detección debe estar entre el inicio de la auditoría y hoy; compromiso y cierre no anteriores a hoy; el plan inicia en la fecha de detección y cierra ≥ compromiso.
7. **Responsables:** el auditor líder registrado en la sesión (o en el modal de cronograma) es el responsable automático de recomendaciones, planes y actividades.
8. **Cierre de auditoría:** se requiere al menos una evaluación, un hallazgo por cada brecha positiva y todos los planes completados.
9. **Auditoría cerrada:** no admite evaluaciones, hallazgos, planes ni actividades nuevas o modificadas.
10. **Duplicados:** un objetivo no puede evaluarse dos veces en la misma auditoría (los eliminados no cuentan).
11. **Textos:** se rechazan cadenas vacías, solo números/símbolos, relleno (`asdf`, `test`, `lorem`), palabras repetidas y baja variedad de letras.
12. **Eliminación lógica:** en **Administración → Eliminados**, filtre por tipo o busque un registro y pulse **Reactivar**. Si la auditoría está inactiva, recupérela primero. Las evaluaciones recuperan los hallazgos y planes archivados con ellas. El Historial conserva los eventos.

### Calendario de Ecuador

El cronograma agrupa los feriados con sus extensiones y fines de semana contiguos. Cada periodo indica cuántos días dura y cuándo se retoma el trabajo. Las celebraciones con punto azul, como Nochebuena y Nochevieja, son informativas y solo quedan bloqueadas si coinciden con un descanso. La fecha original de una conmemoración trasladada también aparece marcada.

Las fechas se calculan localmente con el [calendario nacional 2025–2030](https://www.produccion.gob.ec/wp-content/uploads/2026/11/Calendario-feriados-nacionales-2025-2030-1.pdf) como referencia. En otros años se proyectan las reglas habituales. No se incluyen feriados cantonales ni provinciales. Las suspensiones extraordinarias se mantienen en `extraordinarios` de `public/calendario.js`. Se incluye el jueves 17 de abril de 2025 según el [Decreto 598](https://www.registroficial.gob.ec/quinto-suplemento-al-registro-oficial-no-19-2/). Para 2026 se incluyeron los decretos [249](https://asobanca.org.ec/wp-content/uploads/2025/12/Decreto_Ejecutivo_No._249.pdf), [354](https://www.registroficial.gob.ec/tercer-suplemento-no-258/) y [507](https://esacc.corteconstitucional.gob.ec/storage/api/v1/10_DWL_FL/eyJjYXJwZXRhIjoicm8iLCJ1dWlkIjoiZDZlNzE1YzgtODBmNy00ODgwLWI2MzktZmY0NTFmZGY3YWRmLnBkZiJ9#page=7). Después de actualizar las fechas, reinicie Node y recargue el navegador.

## Interfaz

El panel usa un *app shell* de dos zonas: barra lateral fija (marca, navegación por secciones, usuario de la sesión, estado de la API y cierre de sesión) y área principal con cabecera (auditoría activa, estado, «Nueva auditoría» y cambio de tema), vistas y pie de página.

- **Diseño:** tipografías Albert Sans, Commissioner y Spline Sans Mono; paleta azul marino (`#0F2942`), azul medio (`#144879`) y vino (`#88193D`) sobre superficies claras.
- **Tema oscuro:** el botón de la cabecera alterna claro/oscuro y guarda la preferencia en `localStorage`.
- **Responsive:** por debajo de 960 px la barra lateral se convierte en panel deslizante con fondo oscurecido.
- **Impresión:** al imprimir o guardar como PDF solo se muestra el informe generado, sin menús ni controles.

## API REST

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/api/auth/sesion` | Cuenta identificada por el token de Supabase Auth |
| `GET` | `/api/inicio?auditoria=<id>` | Sesión, catálogos, lista y detalle de la auditoría activa |
| `GET` | `/api/health` | Estado del servicio y conexión a la base |
| `GET` | `/api/dominios` | Catálogo de dominios |
| `GET` | `/api/objetivos?dominio=DSS` | Catálogo de objetivos (filtrable) |
| `GET` | `/api/empresas` | Catálogo de empresas reales del Ecuador y tipos |
| `GET` | `/api/auditorias` | Lista de auditorías activas con métricas |
| `POST` | `/api/auditorias` | Crea auditoría (código automático) |
| `GET` | `/api/auditorias/:id` | Auditoría con evaluaciones, KPIs y cronograma |
| `PUT` | `/api/auditorias/:id` | Actualiza auditoría |
| `DELETE` | `/api/auditorias/:id` | Elimina lógicamente la auditoría |
| `POST` | `/api/auditorias/:id/restaurar` | Restaura una auditoría eliminada |
| `GET` | `/api/auditorias/:id/kpis` | KPIs calculados |
| `GET` | `/api/auditorias/:id/evaluaciones` | Evaluaciones de la auditoría |
| `POST` | `/api/auditorias/:id/evaluaciones` | Crea evaluación (con hallazgo y evidencia opcionales) |
| `PUT` | `/api/evaluaciones/:id` | Actualiza evaluación y su hallazgo |
| `DELETE` | `/api/evaluaciones/:id` | Elimina lógicamente la evaluación y su hallazgo |
| `GET` | `/api/auditorias/:id/hallazgos` | Hallazgos con filtros |
| `DELETE` | `/api/hallazgos/:id` | Elimina lógicamente el hallazgo |
| `POST` | `/api/hallazgos/:id/restaurar` | Restaura un hallazgo eliminado |
| `PUT` | `/api/planes/:id` | Actualiza estado (el avance se deriva) |
| `GET/POST` | `/api/auditorias/:id/cronograma` | Lista/crea actividades |
| `PUT/DELETE` | `/api/cronograma/:id` | Actualiza/elimina lógicamente una actividad |
| `GET` | `/api/auditorias/:id/historial` | Bitácora de esa auditoría |
| `GET` | `/api/eliminados` | Bajas vigentes de todas las auditorías, incluidos los motivos que impiden reactivarlas |
| `GET` | `/api/historial` | Bitácora global (filtrable por `auditoria_id`) |
| `POST` | `/api/historial/:id/restaurar` | Restaura el registro eliminado referido por el evento |
| `GET` | `/api/auditorias/:id/informe/ejecutivo` | Informe ejecutivo |
| `GET` | `/api/auditorias/:id/informe/tecnico` | Informe técnico |

Contrato de error:

```json
{
  "error": "Mensaje general",
  "code": "CODIGO_OPCIONAL",
  "detalles": { "campo": "Mensaje específico" }
}
```

Códigos HTTP usados: `400` JSON inválido, `404` no encontrado, `409` duplicado/auditoría cerrada/conflicto, `422` validación de negocio.

## Notas

- COBIT 2019 es una marca de ISACA. Esta aplicación es una herramienta de apoyo y no sustituye la guía oficial.
- El navegador recuerda la última auditoría abierta y el tema visual. Los datos de auditoría se almacenan en Supabase.
