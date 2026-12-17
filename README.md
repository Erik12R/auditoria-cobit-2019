# Auditoría de TI · COBIT 2019

Aplicación web completa para planificar, registrar y reportar auditorías de TI basadas en **COBIT 2019**. Incluye evaluación de capacidad de los **40 objetivos** de gobierno y gestión, hallazgos con matriz de riesgo, recomendaciones, planes de acción, cronograma, indicadores en tiempo real e informes ejecutivo y técnico.

La persistencia es **real, en PostgreSQL**. No se usa `localStorage` ni `sessionStorage` para datos de auditoría (solo se guarda la preferencia visual del tema y la última auditoría abierta).

---

## Stack

| Capa | Tecnología |
|---|---|
| Frontend | HTML5 semántico, CSS3 (Grid/Flexbox, variables, transiciones), JavaScript ES6+ con `fetch`/`async-await` |
| Backend | Node.js + Express 4 |
| Base de datos | PostgreSQL 14+ (probado con PostgreSQL 16–19) |
| Pruebas | `node:test` + `embedded-postgres` (PostgreSQL real y efímero) |

## Funcionalidades

- **Inicio de sesión obligatorio:** la aplicación solo se abre después de autenticarse; usuarios y sesiones viven en PostgreSQL y la sesión se guarda en una cookie `HttpOnly`.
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

Al reiniciar el servidor se aplica automáticamente `migrations/001-alcance-contrato.sql`. Los registros anteriores mantienen el alcance integral y la aceptación queda pendiente. Abra el contrato desde Informes para completarlo. No ejecute `database.sql` sobre una base que contenga información que desee conservar, porque recrea las tablas.

Para crear una auditoría por API, envíe `tipo_auditoria` (`diagnostico`, `itgc`, `seguridad`, `cumplimiento`, `gobierno` o `integral`), `empresa_ruc` como texto y `acepta_datos` como booleano verdadero, junto con los demás datos de la auditoría. Si se omiten `objetivos_alcance` o `fecha_fin`, se toman los objetivos propuestos o el fin mínimo respectivamente.

## Requisitos

- **Node.js 18 o superior** (desarrollado y probado con Node 22).
- **PostgreSQL 14 o superior** en ejecución.
- Opcional: Docker para levantar PostgreSQL con un solo comando.

## Inicio rápido en Windows

1. Doble clic en `iniciar.bat`.
2. La primera vez se abre el Bloc de notas con `.env`: reemplace `CAMBIA_ESTA_CLAVE` por la contraseña real del usuario `postgres` de PostgreSQL, guarde con `Ctrl+S` y cierre.
3. El lanzador crea la base `auditoria_cobit`, aplica `database.sql` si hace falta y arranca el servidor.
4. Se abre el navegador en <http://localhost:3000>.

No existe modo demo ni base temporal: **todos los datos se guardan en PostgreSQL**. El lanzador detecta el runtime portable de este equipo o, en su defecto, usa el Node instalado en el sistema.

## Puesta en marcha

### 1. PostgreSQL en ejecución

La aplicación usa la instancia local (por defecto `localhost:5432`). Basta con que el servicio de PostgreSQL esté iniciado y que el usuario indicado en `.env` tenga permiso para crear bases de datos (el usuario `postgres` lo tiene).

Si prefiere levantar una instancia con Docker:

```bash
docker compose up -d
```

El contenedor crea la base `auditoria_cobit` y aplica `database.sql` la primera vez. Si el puerto `5432` ya está ocupado, cambie el mapeo en `docker-compose.yml` y ajuste `DATABASE_URL`.

También puede crear la base y cargar el esquema manualmente con pgAdmin o `psql`. No es obligatorio: `iniciar.bat` crea la base y aplica `database.sql` automáticamente cuando todavía no existen.

### 2. Contraseña de PostgreSQL

La primera ejecución crea `.env` a partir de `.env.example` y abre el Bloc de notas:

```env
DATABASE_URL=postgres://postgres:CLAVE@localhost:5432/auditoria_cobit
PORT=3000
```

Reemplace `CLAVE` por la contraseña real y guarde. Si la contraseña contiene `@`, `:` o `/`, escríbala codificada para URL (por ejemplo, `@` se escribe `%40`).

### 3. Arrancar

Doble clic en `iniciar.bat`. El lanzador:

1. Verifica Node.js y las dependencias.
2. Crea la base `auditoria_cobit` si no existe.
3. Aplica `database.sql` solo cuando el esquema aún no está creado (nunca borra datos existentes).
4. Arranca la API y abre <http://localhost:3000>.

Para desarrollo con recarga automática, con Node en el `PATH`:

```bash
npm run dev
```

Si usaba `npm start` y se actualizó el servidor, deténgalo con Ctrl+C antes de iniciar la nueva versión. Recargue la página con Ctrl+Mayús+R. Si el proceso anterior sigue activo, **Eliminados** permite reactivar registros de los últimos 500 movimientos y muestra un aviso hasta que reinicie el servidor y pulse **Actualizar**.

Para preparar la base sin arrancar la interfaz:

```bash
npm run preparar-base
```

## Pruebas

```bash
npm test
```

La suite levanta un **PostgreSQL embebido** en un puerto temporal, aplica `database.sql` y ejecuta las pruebas de integración contra la API real. Cubre autenticación (login, sesión, logout y bloqueo sin sesión), catálogos, validaciones de empresa/cédula/fechas, matriz de riesgo, duplicados, cronograma obligatorio y en días hábiles, evidencia adjunta, avance derivado, KPIs, informes, eliminación lógica, restauración e historial.

Las pruebas usan un PostgreSQL embebido temporal, una carpeta de `uploads` temporal y no afectan la base real de la aplicación.

## Estructura del proyecto

```text
auditoria-cobit-2019/
├── database.sql            # Esquema completo, restricciones, triggers y seed COBIT
├── server.js               # API REST, validaciones de negocio e informes
├── migrations/001-alcance-contrato.sql  # Actualización de auditorías existentes
├── lib/
│   └── empresas.js         # Acceso al catálogo compartido
├── public/
│   ├── alcance.js          # Tipos, selección, plazos y contrato
│   ├── calendario.js       # Días hábiles de Ecuador, compartido con la API
│   ├── index.html          # Dashboard semántico
│   ├── login.html          # Pantalla de inicio de sesión
│   ├── login.js            # Lógica del formulario de acceso
│   ├── logo.jpeg           # Logotipo de la aplicación
│   ├── styles.css          # Tema claro/oscuro y diseño responsive
│   └── app.js              # Lógica del frontend (Vanilla JS)
├── uploads/                # Evidencias adjuntas (se crea en ejecución y no se versiona)
├── scripts/
│   ├── preparar-base.js     # Crea la base y aplica el esquema si falta
│   └── crear-usuario.js     # Crea o restablece usuarios de acceso
├── test/
│   └── api.test.js          # Pruebas del calendario y de la API con PostgreSQL
├── iniciar.bat              # Lanzador de Windows (base real)
├── .env.example
├── docker-compose.yml
├── package.json
└── README.md
```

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

## Acceso y usuarios

Al abrir <http://localhost:3000> la aplicación redirige a `/login.html`. El primer arranque crea automáticamente el usuario administrador:

- **Usuario:** `admin`
- **Contraseña:** `Admin123!`

Puede cambiar esas credenciales iniciales con las variables `ADMIN_USER` y `ADMIN_PASSWORD` del `.env` **antes del primer arranque**. Para crear más usuarios o restablecer una contraseña:

```bash
npm run usuario -- <usuario> <contraseña> [nombre] [Administrador|Auditor]
```

Ejemplo:

```bash
npm run usuario -- jperez ClaveSegura2026 "Juan Pérez" Auditor
```

Las sesiones duran 8 horas, se guardan en la tabla `sesion` (solo el hash del token) y se eliminan al cerrar sesión. Sin sesión, la API responde `401 NO_AUTENTICADO` y las páginas redirigen al login.

## GitHub Pages con la API de Supabase

En esta modalidad la web usa la URL y una clave pública de Supabase. La función `cobit` ejecuta la API de auditoría y usa la conexión a PostgreSQL que Supabase le proporciona. El inicio de sesión conserva las cuentas de la aplicación. [Claves de Supabase](https://supabase.com/docs/guides/getting-started/api-keys) · [Variables de las Edge Functions](https://supabase.com/docs/guides/functions/secrets)

1. En el **SQL Editor** del proyecto nuevo, ejecuta [supabase.sql](supabase.sql) y luego [supabase-acceso.sql](supabase-acceso.sql). Si ya instalaste el esquema de auditoría, ejecuta únicamente el segundo archivo.
2. Para conservar las cuentas, inicia la base actual y ejecuta `npm run exportar:usuarios` desde el proyecto. Abre `.publicacion/usuarios-supabase.sql` y ejecútalo en el **SQL Editor** de Supabase. El archivo contiene hashes privados y queda excluido de Git. La importación conserva las cuentas ya creadas en el destino. Las auditorías y sus evidencias requieren una migración de datos aparte.
3. Completa `SUPABASE_URL` en el `.env` privado con la **Project URL** de **Connect**. Copia la clave **anon** en `SUPABASE_ANON_KEY` o la **Publishable key** en `SUPABASE_PUBLISHABLE_KEY`. Deja vacía la otra variable y ejecuta `npm run configurar:supabase`.
4. Con la [CLI de Supabase](https://supabase.com/docs/guides/functions/deploy), ejecuta `npx supabase login`, `npx supabase link --project-ref TU_REFERENCIA` y `npx supabase functions deploy cobit --use-api`. La referencia es la parte de la URL que precede a `.supabase.co`.
5. En GitHub Desktop confirma los cambios del proyecto, incluido `supabase-publicacion.json`, y pulsa **Push origin**. Abre [la aplicación](https://erik12r.github.io/auditoria-cobit-2019/) e inicia sesión con la cuenta importada. Si la cuenta todavía usa la contraseña de fábrica publicada en este repositorio, establece primero una contraseña privada en la base de origen antes de exportarla. La API pública rechaza esa contraseña de fábrica.

GitHub Pages publica la URL y la clave pública desde `supabase-publicacion.json`. La contraseña de PostgreSQL y las claves `service_role` o `sb_secret_` se mantienen privadas. [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)

## Express con conexión directa a PostgreSQL de Supabase

1. En Supabase abre **SQL Editor → New query**, pega el contenido completo de [supabase.sql](supabase.sql) y pulsa **Run**. Usa un proyecto nuevo para la aplicación. El archivo crea tablas, validaciones, catálogo COBIT y almacenamiento de evidencias en una transacción sin borrar registros.
2. En **Connect → Session pooler**, copia la cadena PostgreSQL del proyecto con el puerto 5432. Reemplaza `[YOUR-PASSWORD]` por tu contraseña de PostgreSQL. Si incluye caracteres reservados como `@` o `#`, codifica solo la contraseña para la URL. Añade `sslmode=require` a la cadena.
3. Actualiza `DATABASE_URL` en tu `.env` privado siguiendo el [ejemplo de conexión directa](.env.supabase-postgres.example). Activa `EVIDENCIAS_EN_POSTGRES=true` y establece `ADMIN_PASSWORD` antes del primer inicio. Express conserva su propio inicio de sesión y usa la conexión PostgreSQL desde el servidor.
4. Para verificar el esquema ejecuta `npm run preparar-base`. Después inicia con `npm start` para uso local o con `npm run publicar:tailscale` para el enlace público de GitHub Pages. En Supabase, ese comando usa la base configurada en `DATABASE_URL`.

El esquema nuevo empieza sin auditorías anteriores. Cambiar `DATABASE_URL` conecta la aplicación a otra base y requiere una migración aparte si deseas trasladar los registros existentes. [Conexiones a PostgreSQL de Supabase](https://supabase.com/docs/guides/database/connecting-to-postgres)

## Usar la aplicación desde GitHub Pages con Tailscale

El [enlace del proyecto](https://erik12r.github.io/auditoria-cobit-2019/) lleva al inicio de sesión HTTPS de la aplicación. GitHub Pages sirve la entrada. Node.js y PostgreSQL se ejecutan en la computadora anfitriona.

1. Conecta Tailscale e inicia PostgreSQL en la computadora que aloja el proyecto. Ejecuta `npm run publicar:tailscale` desde la carpeta del proyecto. Si Tailscale muestra una autorización para habilitar Funnel, complétala con tu cuenta.
2. Cuando el comando verifique el acceso HTTPS, actualizará `publicacion.json` con el enlace. En **GitHub Desktop**, confirma el cambio y pulsa **Push origin**. En **Settings → Pages**, la fuente debe ser **main** y **/(root)**.
3. Abre el enlace de GitHub Pages para probar el inicio de sesión. Con PostgreSQL local, el comando prepara la base independiente `auditoria_cobit_publica`. Con Supabase, usa el proyecto indicado en `.env`. El comando informa dónde se encuentra la contraseña inicial. Para invitar a otras personas, crea cuentas de auditor en esa base.

La computadora y el comando deben seguir activos mientras la aplicación esté disponible para los invitados. Con **Ctrl+C** termina el servidor y la publicación de Funnel. [Documentación de Tailscale Funnel](https://tailscale.com/docs/features/tailscale-funnel)

## Publicar desde GitHub

El archivo `render.yaml` despliega Express como un servicio web de Render conectado a una base PostgreSQL administrada. El enlace público de Render abre el inicio de sesión y sirve la interfaz y la API desde el mismo dominio.

1. En Neon, crea un proyecto PostgreSQL independiente y copia la URL de conexión directa con SSL (sin el pooler). Mantén la URL en las variables privadas del alojamiento.
2. Abre [Deploy to Render](https://render.com/deploy?repo=https%3A%2F%2Fgithub.com%2FErik12R%2Fauditoria-cobit-2019). Conecta la cuenta de GitHub con acceso al repositorio `Erik12R/auditoria-cobit-2019`. Si es privado, autoriza a Render a leer ese repositorio.
3. Coloca la URL de PostgreSQL en `DATABASE_URL`. El primer arranque crea el esquema si la base está vacía. Los siguientes arranques conservan las auditorías.
4. Cuando el servicio esté activo, abre su URL `onrender.com`. Entra con el usuario `admin` y el valor que Render generó para `ADMIN_PASSWORD` en **Environment**.

El despliegue usa una base independiente. Para invitar a otras personas, crea cuentas de auditor con `npm run usuario` configurando antes `DATABASE_URL` de esa misma base en tu terminal. Las evidencias nuevas se almacenan en PostgreSQL para que persistan entre reinicios.

El servicio web gratuito de Render puede tardar en abrir tras un periodo sin visitas. La base y las evidencias comparten el límite del plan PostgreSQL que elijas. [Límites de Render](https://render.com/docs/free) · [Planes de Neon](https://neon.com/docs/introduction/plans)

## Acceso desde otros equipos (red local o Tailscale)

Con `HOST=0.0.0.0` y `PORT=3000`, la misma aplicación atiende por Wi-Fi y Tailscale. Mantenga la computadora encendida y el servidor en ejecución.

1. Conecte los dos dispositivos a la misma Wi-Fi o a la misma red de Tailscale. El dispositivo debe tener permiso para acceder al puerto TCP 3000 de la computadora.
2. Ejecute `npm start` en la carpeta del proyecto. La consola separa las direcciones de acceso. Por ejemplo,

   ```text
   Auditoría COBIT 2019 en http://localhost:3000
     Red local (wlp0s20f3) → http://192.168.1.45:3000
     Tailscale → http://100.86.165.43:3000
   ```

3. Desde el navegador del otro dispositivo, abra la dirección de **Tailscale** para acceder desde otra red o con datos móviles. Si ambos dispositivos comparten Wi-Fi, también puede usar la dirección de **Red local**. Inicie sesión con su usuario de la aplicación.

Al arrancar, el servidor comprueba el formulario de inicio de sesión desde la propia computadora en cada IP anunciada. Si cambia de Wi-Fi, reinicie el servidor para consultar la IP actual. Las IP del ejemplo pueden ser distintas de las suyas.

Para comprobar el acceso desde otro dispositivo, añada `/login.html` a la dirección y ábrala en su navegador. Al atender la primera solicitud externa en cada dirección, la consola indica **Acceso remoto**. Confirme que aparece el formulario. Si solo abre en la computadora, revise si la red permite conexiones entre equipos y si el firewall admite el puerto de la aplicación. Si activó Tailscale después de iniciar el servidor, consulte la IP con `tailscale ip -4` y añada el puerto al final.

Si el enlace de Tailscale falla, revise que ambos dispositivos estén conectados, que las reglas de acceso de Tailscale permitan el puerto de la aplicación y que el firewall de la computadora acepte ese tráfico en la interfaz de Tailscale. No necesita abrir puertos en el router ni publicar PostgreSQL. Para limitar el acceso a la propia computadora, configure `HOST=127.0.0.1` y reinicie el servidor.

## Interfaz

El panel usa un *app shell* de dos zonas: barra lateral fija (marca, navegación por secciones, usuario de la sesión, estado de la API y cierre de sesión) y área principal con cabecera (auditoría activa, estado, «Nueva auditoría» y cambio de tema), vistas y pie de página.

- **Diseño:** tipografías Albert Sans, Commissioner y Spline Sans Mono; paleta azul marino (`#0F2942`), azul medio (`#144879`) y vino (`#88193D`) sobre superficies claras.
- **Tema oscuro:** el botón de la cabecera alterna claro/oscuro y guarda la preferencia en `localStorage`.
- **Responsive:** por debajo de 960 px la barra lateral se convierte en panel deslizante con fondo oscurecido.
- **Impresión:** al imprimir o guardar como PDF solo se muestra el informe generado, sin menús ni controles.

## API REST

| Método | Ruta | Descripción |
|---|---|---|
| `POST` | `/api/auth/login` | Inicia sesión y emite la cookie de sesión |
| `POST` | `/api/auth/logout` | Cierra la sesión activa |
| `GET` | `/api/auth/sesion` | Devuelve el usuario de la sesión actual |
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
- El tema claro/oscuro y la última auditoría abierta se recuerdan en el navegador; **los datos de auditoría viven exclusivamente en PostgreSQL**.
- Las evidencias adjuntas se guardan en `uploads/` (ignorada por Git). Puede cambiar la ruta con la variable `UPLOADS_DIR` del archivo `.env`.
- El acceso se protege con cookie de sesión `HttpOnly`; las contraseñas se almacenan como hash `scrypt` con sal única, nunca en texto plano.
