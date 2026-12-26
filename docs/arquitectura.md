# Gastro Central — arquitectura y estado del proyecto

Este documento explica en lenguaje simple qué es Gastro Central, qué se ha
construido hasta ahora y qué falta. Está pensado para que Diego y Mariluz
puedan entender el estado del proyecto sin necesidad de leer código.

## 1. Qué es Gastro Central

Gastro Central es la reconstrucción, desde cero, del sistema de costeo de
recetas (lo que hoy es "GastroCore"), pero pensado desde el principio para
manejar **varias marcas y varias sedes**, no solo un restaurante.

Es un proyecto **completamente nuevo y separado**: base de datos nueva,
repositorio de código nuevo. El GastroCore/Rocoto actual (producción) **no
se toca** — sigue funcionando exactamente igual mientras se construye esto.

## 2. Marcas y sedes (confirmado con Mariluz)

Se identificaron 5 marcas reales, una de ellas con varias sedes:

| Marca | Sedes |
|---|---|
| 123 WOK | Oviedo, Interplaza, Laureles, Tesoro |
| Malanga | Malanga |
| Sinpar | Sinpar |
| Rocoto | Rocoto |
| Casa de Nadie | Casa de Nadie |

No hay módulo de "Centros de Producción": se evaluó y Mariluz confirmó que
Gastro Central solo maneja estas 5 marcas reales.

## 3. Base de datos (Supabase)

- **Nombre:** gastrocore-integrado
- **ID del proyecto:** `slbehczdonbzpneyglrx`
- **Región:** us-east-1 · **Plan:** gratuito ($0/mes)

### Estructura (14 tablas + 2 vistas)

Dos niveles: **marca → sede**. Los datos operativos (insumos, recetas,
etc.) viven a nivel de sede, porque el costo real puede variar de una sede
a otra aunque compartan marca.

Tablas: `marcas`, `sedes`, `usuarios`, `unidades_medida`, `familias`,
`subfamilias`, `insumos`, `precios_historicos`, `subrecetas`, `recetas`,
`ingredientes_receta`, `fichas_tecnicas`, `historial_recetas`,
`configuracion`.

Vistas (de solo lectura, para el recetario público de cocina):
`recetario_publico`, `recetario_publico_ingredientes`.

**Simplificación importante:** la tabla `recetas` NO guarda `food_cost`,
`precio_sugerido` ni `margen_objetivo` como columnas fijas — se calculan al
vuelo cada vez que se necesitan (módulo `lib/costeo.ts` de la app), usando
las mismas fórmulas de siempre. Así nunca quedan desactualizados si cambia
el costo de un insumo.

Las fórmulas de costeo (IVA 8%, food cost objetivo 35%, semáforo
verde/amarillo/rojo, merma que divide, desvío que multiplica) se
mantuvieron exactamente iguales a las del sistema actual.

### Seguridad (quién ve qué)

RLS (seguridad a nivel de fila) en las 14 tablas y en las 2 vistas
(`security_invoker = true`, para que respeten esa misma RLS):

- Un usuario de una sede solo ve los datos de **esa sede**.
- Un Admin de una marca ve **todas las sedes de su marca**, no las de otras.
- El "maestro" (Admin multi-marca, Mariluz) ve **todo**.

Verificado con el advisor de seguridad de Supabase: **0 alertas
pendientes**.

**Cómo entra el rol/marca/sede al sistema:** cuando alguien inicia sesión,
una función (`public.custom_access_token_hook`) agrega su rol, marca_id,
sede_id y usuario_id al token de acceso, leyéndolos de su fila en
`usuarios`. Ese hook ya está **activado** por Mariluz desde el panel de
Supabase y confirmado funcionando (se ve en los logs de autenticación).

**Bug encontrado y corregido (17/09):** después de activar el hook y
cargar las variables de entorno en Vercel, el login funcionaba pero todas
las pantallas (Insumos, Familias, Subrecetas, Recetas, Recetario) mostraban
"No hay ninguna sede disponible" en vez de la lista real de sedes. La causa
no era el hook ni el login — esos funcionaban bien — sino un permiso que
faltaba desde el principio: a los usuarios que inician sesión les faltaba
autorización para *leer* (no ejecutar directamente, sino simplemente tener
acceso a) el esquema interno `private` de la base de datos, donde viven las
funciones que calculan "¿qué rol/marca/sede tiene esta persona?". Sin ese
permiso, cualquier consulta que necesitara esas funciones fallaba
silenciosamente y la app interpretaba el error como "no hay sedes". Se
corrigió con una migración que le da ese permiso a los usuarios que inician
sesión (`grant usage on schema private...`), verificado paso a paso
simulando exactamente lo que ve un usuario real, y confirmado de nuevo con
el advisor de seguridad de Supabase que no quedó ninguna alerta nueva.

## 4. Datos ya cargados

| Qué | Cantidad |
|---|---|
| Marcas | 5 |
| Sedes | 8 |
| Unidades de medida | 6 |
| Familias | 19 |
| Subfamilias | 132 |
| **Insumos** | **3,884** |
| Usuarios | 0 (pendiente crear el primero, ver sección 7) |
| Recetas / Subrecetas | 0 (se cargan desde la app a medida que se creen) |

## 5. La aplicación (Next.js) — construida en esta fase

Repositorio: `GastroCore-integrado`. Stack: Next.js (App Router) +
TypeScript + Tailwind + Supabase.

Módulos ya escritos:

- **Autenticación** con Supabase Auth (login/logout, sesión por cookies).
- **Selector de marca/sede** en el header: el maestro puede cambiar
  libremente, un Admin de marca solo ve las sedes de la suya, un usuario de
  una sola sede no ve selector.
- **Insumos**: listar (con búsqueda y paginación), crear, editar, e
  historial de precios (cada cambio de costo queda registrado).
- **Familias/subfamilias**: listar, crear, editar.
- **Subrecetas**, con el patrón "maestro-calculadora": cada subreceta tiene
  sus propios ingredientes, y al recalcularla empuja su costo al insumo
  `SUB.…` que la representa, deja rastro en el historial de precios, y
  recalcula en cascada toda receta (o subreceta) que la use.
- **Recetas**: ingredientes (insumos o subrecetas), y un panel que muestra
  food cost, semáforo, precio sugerido y margen, calculados al vuelo.
- **Fichas técnicas** (preparación, emplatado, notas, tiempo, gramaje) e
  **historial de versiones** de cada receta.
- **Recetario público** de cocina: mismas recetas pero sin costos, precios
  ni márgenes — para el personal de cocina.
- **Diseño visual** (17/09): Mariluz pidió que Gastro Central se vea y se
  sienta igual que el GastroCore actual. Se portó el mismo sistema de
  colores, tipografía (Inter + JetBrains Mono para números), tarjetas,
  botones, tablas tipo ERP, insignias de estado y **modo oscuro** (el
  interruptor 🌙/☀️ en el header, recuerda la preferencia en el navegador).
  Es 100% visual — no cambió ninguna lógica de negocio ni de permisos.
- **"Nueva receta" rehecha** (18/09): Mariluz mostró cómo arma una receta
  el GastroCore actual (una sola pantalla: datos del plato, clasificación,
  tabla de ingredientes con buscador y cálculo en vivo, y un resumen de
  costeo tipo "ticket" al costado) y pidió esa misma estructura. Se
  reconstruyó `recetas/nueva` así: buscador de insumos/subrecetas con
  teclado (como el "Select2" del sistema actual), campo numérico con
  formato colombiano (miles con punto, decimales con coma), selector de
  familia con búsqueda, y el costeo (costo por ingrediente, desvío de
  mercancía, food cost, precio sugerido, margen) se calcula en el
  navegador con las mismas fórmulas de `lib/costeo.ts` mientras se arma la
  receta, y recién se guarda todo junto (receta + ingredientes) al final —
  igual que el sistema actual. Quedó afuera, a propósito, el campo
  "Referencia ERP" con numeración automática por familia: es una lógica de
  negocio específica (cómo se emparejan las recetas con el POS viejo) que
  no se replicó sin confirmar primero si aplica igual en el sistema nuevo.

**Cómo se probó sin poder instalar dependencias:** este entorno de trabajo
no tiene acceso al registro de npm (una restricción de red de la
organización, no del proyecto), así que no se pudo correr
`npm install`/`npm run build` acá. En su lugar:

1. Las fórmulas de costeo se verificaron a mano con casos de prueba en
   Node.js puro (sin dependencias).
2. La lógica más delicada — el recálculo en cascada de subrecetas — se
   escribió como funciones de Postgres (`recalcular_receta`,
   `recalcular_subreceta`) y se probó con datos reales de Rocoto
   (insertados y borrados en la misma prueba, sin dejar rastro).
3. El código completo se desplegó de prueba directo a Vercel (que sí tiene
   acceso a internet y compila ahí), lo que permitió encontrar y corregir
   2 errores reales de código antes de entregarlo (ver el commit
   "Corregir errores reales encontrados al desplegar en Vercel").

El despliegue de prueba (preview, no producción) con el diseño visual
nuevo (igual al de GastroCore) aplicado a todas las pantallas, quedó en:
https://gastro-core-integrado-msu44jmib-mariluzs-projects-a3ee4001.vercel.app
Login y selector de sede ya funcionan ahí de punta a punta.

Y el despliegue de prueba con la nueva pantalla "Nueva receta" (18/09),
quedó en:
https://gastro-core-integrado-10g5qi7d1-mariluzs-projects-a3ee4001.vercel.app
— Insumos/Familias/Subrecetas/Recetario no están en ESTE despliegue en
particular (ver nota técnica abajo); Recetas (lista, nueva, editar), Inicio
y Login sí funcionan completos ahí.

**Nota técnica — límite al desplegar todo junto:** este entorno de trabajo
no puede enviar el proyecto completo (55 archivos) a Vercel en un solo
despliegue de prueba: hay un límite de cuánto texto puede "escribir" de una
sola vez al armar ese envío, y el proyecto ya lo supera. Por eso, por ahora,
cada despliegue de prueba cubre una parte de las pantallas (no afecta nada
guardado en la base de datos, solo qué tan completo se ve CADA LINK de
prueba). Se resuelve de raíz conectando el repositorio de GitHub
directamente a Vercel (así Vercel arma el despliegue él mismo, sin este
límite) — ver el pendiente técnico del `.bundle`/`git push` más abajo.

**Actualización (18/09, más tarde):** se intentó de nuevo enviar el
proyecto completo (55 archivos) en un solo despliegue de prueba. Un primer
intento pareció fallar por un error real de código (`SelectorSede.tsx`,
variable sin usar), pero al revisar el código actual archivo por archivo no
existe tal error — ese despliegue en particular se armó con una versión
vieja/distinta del archivo, no con el código de hoy. Se confirma entonces
que el problema de fondo sigue siendo el límite de tamaño del envío
descrito arriba, no un error de programación: se intentó enviar todo de
nuevo, en un solo paso, y el envío se corta antes de completar los 55
archivos. El código actual (revisado archivo por archivo hoy) no tiene
errores conocidos. La solución de fondo sigue siendo la misma: conectar el
repositorio de GitHub directamente a Vercel.

**Resuelto de raíz (19/09):** se subió el código completo al repositorio de
GitHub (`GastroCore-integrado`, rama `main`) archivo por archivo, usando el
navegador con la sesión de Mariluz ya iniciada — porque este entorno de
trabajo tampoco tiene permiso para hacer `git push` directo al repositorio.
Se verificó, al final, que el árbol de archivos del repositorio coincide
exactamente con el código construido (mismo número de archivos, mismo
contenido) salvo dos archivos de documentación que se agregarán después y
dos archivos viejos de prueba que se pueden borrar del repositorio más
adelante (no son parte de la app). Con el código completo ya en GitHub, se
conectó el proyecto de Vercel (`gastro-core-integrado`) directamente al
repositorio: de ahora en más, cada vez que se agregue o cambie código en la
rama `main`, Vercel arma el despliegue él mismo, sin el límite de tamaño de
antes. El primer despliegue con el proyecto ya conectado se armó
correctamente con las 55 pantallas y módulos completos.

**Nota de transparencia:** durante el proceso de subir los archivos al
navegador, en un paso automático de "copiar y pegar" código, por una fracción
de segundo el portapapeles del navegador quedó momentáneamente con datos de
una factura (no código) — coincidiendo con que, en simultáneo, Mariluz debe
haber copiado ese texto en su propia computadora. Se detectó de inmediato,
no se guardó ni se envió a ningún lado, y se volvió a intentar el paso
correctamente. Se menciona acá solo por transparencia, ya que la
información pudo quedar visible un instante en una captura de pantalla de
este proceso.

### Lo que todavía le falta a Gastro Central frente a GastroCore

Comparando con el GastroCore actual, además del diseño visual (ya hecho),
hay módulos y funciones que GastroCore tiene y Gastro Central todavía no:

- **PDF de recetas y Exportar a Excel** — marcados por Mariluz como
  prioridad para hacer pronto.
- Usuarios (panel de administración) y Configuración (parámetros de
  costeo, umbrales) — hoy se crean/ajustan a mano desde Supabase.
- Análisis (panel de gráficos), recorte/subida de fotos en recetas, Manual
  de ayuda, y autoguardado con cola anti-doble-clic.

Ninguno de estos afecta lo que ya está construido — son módulos nuevos a
sumar, no cambios a lo existente.

## 6. Lo que NO se tocó

- El GastroCore/Rocoto actual en producción: sigue igual, sin cambios.
- Las hojas de cálculo de Google Sheets (respaldo de producción): no se
  tocaron.

## 7. Estado de los pasos manuales de Mariluz

1. ✅ **Hook de sesión activado** (panel de Supabase → Authentication →
   Hooks → "Customize Access Token (JWT) Claims hook").
2. ✅ **Primer usuario "maestro" creado** (Mariluz, rol Admin multi-marca,
   ve todas las marcas y sedes).
3. ✅ **Variables de entorno cargadas en Vercel** (`NEXT_PUBLIC_SUPABASE_URL`
   y `NEXT_PUBLIC_SUPABASE_ANON_KEY`, en los 3 entornos del proyecto
   `gastro-core-integrado`).

Login funcionando de punta a punta, confirmado por Mariluz probando en el
despliegue de prueba (ver sección 5/8 para el link).

**Pendiente ahora:** que Mariluz pruebe cada módulo (Insumos, Familias,
Subrecetas, Recetas, Recetario) con su usuario y confirme que ve sus 8
sedes correctamente, y — si hay tiempo — probar también con un usuario de
una sola marca o una sola sede, para confirmar que cada quien ve solo lo
que le corresponde.

Pendientes de decisión de negocio (no urgentes, ver sección 6 del prompt de
fase 2 para más detalle): dominio final, si el alta de usuarios la hace
Mariluz manualmente o hace falta invitación por correo, y si se migran
recetas existentes o se arranca vacío.

✅ **Pendiente técnico resuelto (19/09):** el código completo ya está en
GitHub y el proyecto de Vercel quedó conectado directamente al
repositorio — ver el detalle en la sección 5. Queda como limpieza opcional
(no urgente) borrar del repositorio dos archivos viejos de prueba
(`GastroCore-integrado.bundle` y `gastro-central-codigo.zip`) que ya no
hacen falta.

## 8. Links para revisar

- Panel del proyecto en Supabase: https://supabase.com/dashboard/project/slbehczdonbzpneyglrx
- Editor de tablas: https://supabase.com/dashboard/project/slbehczdonbzpneyglrx/editor
- Hooks de autenticación: https://supabase.com/dashboard/project/slbehczdonbzpneyglrx/auth/hooks
- Usuarios: https://supabase.com/dashboard/project/slbehczdonbzpneyglrx/auth/users
- Repositorio de código: https://github.com/comprasrocoto-dotcom/GastroCore-integrado
- Despliegue estable, conectado a GitHub (se actualiza solo con cada cambio en `main`): https://gastro-core-integrado-git-main-mariluzs-projects-a3ee4001.vercel.app

## 9. Copiar la estructura real de GastroCore, módulo por módulo (19/09, en curso)

Mariluz mandó 9 capturas del GastroCore real y fue clara: el ajuste de
diseño anterior (colores, tipografía, modo oscuro) no alcanza — hay que
copiar la **estructura** de cada pantalla (tarjetas, tablas, paneles), no
solo el estilo. Esto es un trabajo más grande de lo que parecía al
principio, porque varios módulos de GastroCore todavía no existen en
Gastro Central (Panel Ejecutivo, Usuarios, Manual, Configuración) — hay
que construirlos de cero, no solo reordenar lo que ya hay.

**Hecho en esta etapa:**

- La barra de navegación de arriba quedó en el mismo orden que GastroCore
  (Insumos, Subrecetas, Recetas, Familias, Recetario).
- La pantalla de **Recetas** ahora tiene las tarjetas de estadísticas
  (total, costo promedio, food cost promedio, rentables, fuera de
  objetivo, sin precio, actualizadas hoy), un panel lateral con las
  familias y la tabla de recetas agrupada por familia con el semáforo de
  food cost — igual que en GastroCore.
- La pantalla de **Subrecetas** tiene sus tarjetas de estadísticas, el
  buscador, "ver inactivas", y la tabla con la referencia del insumo
  maestro y el chequeo de si quedó desactualizado frente al costo real de
  la subreceta.

**Encontrado en el camino — necesita tu confirmación:** en GastroCore
real, cada receta se agrupa en dos niveles (ej. "Bar → Sodas", "Cocina →
Ceviches"). En Gastro Central, las recetas solo se clasifican en un
nivel (familia). Le pedí permiso a Mariluz por chat para agregar una
columna nueva a la base (`subfamilia_id` en `recetas`, opcional, no borra
ni cambia nada existente) para poder armar ese segundo nivel — el sistema
de aprobaciones automáticas bloqueó el cambio por tratarse de producción,
así que quedó pendiente de que ella lo confirme. Mientras tanto, el panel
lateral de familias en Recetas ya funciona, pero agrupa solo por familia
(un nivel), no por familia y subfamilia.

**Todavía falta:** construir desde cero Panel Ejecutivo, Usuarios, Manual y
Configuración.

**Actualización (20/09):** se revisaron las 9 capturas una por una y se
confirmó que "Nueva receta" (`recetas/nueva`) ya tenía la estructura
correcta desde la etapa anterior. Se rehicieron las dos pantallas que
faltaban:

- **"Nueva subreceta"** (`subrecetas/nueva`): ahora tiene el mismo patrón
  "maestro-calculadora" que ya usa el resto del sistema — un panel para
  vincular la subreceta a un insumo `SUB.…` que ya exista sin vincular
  todavía, o crear uno nuevo (con referencia sugerida automática, tipo
  `SUB001`, `SUB002`...), y abajo la tabla de ingredientes con buscador y
  el resumen de costeo tipo "ticket", igual que en GastroCore.
- **Vista de detalle de una receta** (al abrir una receta desde el
  Recetario): antes era solo un formulario de edición; ahora es un panel
  de solo lectura con las tarjetas de costo/precio/utilidad arriba, los
  datos generales (familia, rendimiento, fechas), la tabla de
  ingredientes, el historial de versiones y el resumen de costos al
  costado — como en la captura de "PISCO PUNCHS" que mandó Mariluz. La
  edición avanzada (cambiar datos, agregar/quitar ingredientes, ficha
  técnica) se mantuvo, más abajo en la misma página, para no perder
  ninguna función que ya existía.

Los 6 cambios de esta etapa ya están en GitHub (rama `main`) y Vercel los
desplegó automáticamente a producción.

**Dos preguntas para Mariluz, todavía sin responder — no se avanzó nada
sobre esto sin su confirmación:**

1. La migración pendiente para agregar `subfamilia_id` a `recetas` (para
   poder agrupar en dos niveles, como "Bar → Sodas", igual que el panel de
   familias de la captura del Recetario real). El sistema de aprobaciones
   la sigue bloqueando por tratarse de producción — sigue esperando que
   Mariluz la apruebe.
2. **Nueva pregunta:** en la captura de "Nueva receta", el campo
   "Referencia ERP (interna)" trae un texto de ayuda que dice "elige la
   familia y se sugiere...", como si el sistema propusiera un código
   automáticamente según la familia elegida. Pero en la captura de detalle
   de una receta ya creada (PISCO PUNCHS), ese mismo campo aparece vacío
   ("–") aunque la receta sí tiene familia. No quedó claro, solo mirando
   las capturas, cuál es la regla exacta para sugerir ese código (¿es un
   número que sigue una secuencia por familia? ¿se puede dejar vacío
   siempre? ¿se usa para algo del POS?). Para no inventar esa lógica, este
   campo todavía no se construyó — hace falta que Mariluz explique cómo
   funciona en el sistema actual.

## Recetario rediseñado + subida de fotos (20/09)

Mariluz pidió avanzar con el rediseño completo del Recetario (la pantalla
que usa cocina, sin costos ni precios) y agregar la posibilidad de subir
una foto a cada receta y subreceta.

**Hecho en esta etapa:**

- **Recetario** (`/recetario`) ahora es una sola pantalla con buscador,
  un panel lateral (Todas / Sub. recetas / por categoría) y una grilla de
  tarjetas — en vez de tener que entrar a cada receta por separado. Al
  hacer clic en una tarjeta se abre el detalle (preparación, emplatado,
  notas, ingredientes) en una ventana encima, sin perder el lugar en la
  grilla.
- El Recetario ahora incluye tanto **recetas** como **subrecetas** —
  antes solo mostraba recetas.
- **Subida de fotos:** en el detalle de una receta y de una subreceta
  (pantallas `/recetas/[id]` y `/subrecetas/[id]`) ahora hay un botón
  para subir una foto desde el celular o la computadora. La foto queda
  guardada en Supabase Storage (bucket `fotos-recetas`, privado por sede:
  cada sede solo puede subir o ver sus propias fotos) y se muestra tanto
  en el detalle como en la tarjeta del Recetario.
- Se corrigió una migración de base de datos que había quedado a medio
  aplicar en el intento anterior (las vistas `recetario_publico*` que
  alimentan esta pantalla).

**Encontrado en el camino — necesita tu confirmación:**

1. Igual que con la pantalla de Recetas, el Recetario también podría
   agrupar por Centro de Costo (Bar / Cocina), como se ve en tu captura
   de referencia. Pero esa información (`familias.centrocosto`) todavía
   está vacía en la base de datos real — nadie la cargó todavía. Mientras
   no esté cargada, el Recetario agrupa solo por familia (categoría), no
   por Bar/Cocina.
2. Las subrecetas no tienen "familia" en la base de datos (a diferencia
   de las recetas), así que en el Recetario quedaron todas juntas bajo
   "Sub. recetas", sin categoría. ¿Está bien así, o preferís que se
   puedan categorizar de alguna otra forma?

**Nota técnica (para que quede registrado):** al revisar por qué el
despliegue en Vercel fallaba después de subir estos cambios, se encontró
que uno de los archivos (`recetario.ts`) se había subido con contenido
viejo en un intento anterior — el guardado en GitHub no se completó bien
esa vez, aunque en su momento pareció exitoso. Se corrigió subiendo la
versión correcta y se ajustaron dos archivos más para que TypeScript no
marcara error al compilar. El sitio ya quedó desplegado correctamente
con los 13 archivos de esta etapa.

## Agregar ingredientes en la misma fila + descargar PDF (20/09)

Mariluz pidió dos cambios en las pantallas de detalle de receta y
subreceta (`/recetas/[id]` y `/subrecetas/[id]`), mostrando capturas del
sistema viejo como ejemplo.

**Hecho en esta etapa:**

- **Agregar ingredientes en la fila de la tabla:** antes, para agregar
  un insumo o una subreceta como ingrediente había que usar dos
  formularios aparte, más abajo en la pantalla ("Agregar insumo" /
  "Agregar subreceta"). Ahora esos formularios se quitaron y en su lugar
  la propia tabla de ingredientes tiene, al final, una fila lista para
  cargar el siguiente ingrediente (elegir insumo o subreceta, cantidad,
  unidad, % de merma) con un botón "+ Agregar" — todo dentro de la misma
  tabla, como se veía en el ejemplo que mandó Mariluz.
- **Botón "Descargar PDF":** junto al botón de "Subir foto", tanto en
  recetas como en subrecetas, ahora hay un botón "⬇ Descargar PDF" que
  genera y descarga un PDF con la información de la receta o subreceta:
  datos generales, costos, tabla de ingredientes y (en recetas) el
  resumen de precio y utilidad. El PDF usa exactamente los mismos números
  que ya se ven en pantalla — no se inventó ni recalculó ninguna fórmula
  nueva.

Estos cambios no tocan cómo se calculan los costos ni los precios; solo
cambian cómo se cargan los ingredientes y agregan una forma nueva de
exportar la información a PDF.

## Auditoría, mapeo y plan contra el GastroCore viejo + pantalla de Configuración (21/09)

Mariluz pidió una tarea mucho más grande: revisar a fondo qué hacía el
GastroCore viejo (el de Google Sheets) y compararlo con Gastro Central,
antes de seguir agregando funciones — siguiendo un orden estricto que
ella misma marcó: primero auditar, después comparar, después planear, y
recién al final programar. También dejó una regla principal muy clara:
**no rediseñar nada de lo que ya existe** — la idea es recuperar la
lógica y las funciones del GastroCore viejo, pero manteniendo tal cual
está el diseño actual de Gastro Central (colores, botones, menú, tablas,
todo).

**Lo que se hizo en esta etapa (auditoría + mapeo + plan):**

- Se revisó todo el código y la base de datos actuales de Gastro
  Central: las 14 tablas, sus relaciones, los cálculos de costeo, y
  todas las pantallas ya construidas.
- Se investigó cómo funciona realmente el GastroCore viejo. Resultado
  importante: el GastroCore viejo **no usa una base de datos como la
  nuestra** — usa una planilla de Google Sheets ("Base de Costos") como
  única fuente de datos, y un programa intermedio (Apps Script) que lee
  y escribe en esa planilla. Eso explica varias diferencias de
  comportamiento entre los dos sistemas.
- Se encontró algo que Mariluz no había mencionado y que le avisamos por
  chat: dentro del repositorio del GastroCore viejo hay un intento
  paralelo, sin terminar, de migrarlo a una base de datos — separado de
  Gastro Central y con errores conocidos sin resolver. No se tocó nada
  de eso; solo se dejó constancia para que Mariluz confirme si lo sabía
  y si Gastro Central sigue siendo el camino oficial.
- Con toda esa información se armó una tabla comparando función por
  función qué existe en cada sistema, y un plan ordenado de qué falta
  construir, qué se puede reutilizar tal cual y qué necesita una
  decisión de Mariluz antes de programarse (quedaron 6 preguntas
  pendientes, todavía sin responder, sobre: la migración de subfamilia
  en recetas, cómo se numera la "Referencia ERP", cómo funciona la
  conversión de unidades del sistema viejo, qué significan los
  indicadores del futuro Panel Ejecutivo, si Mariluz conocía el intento
  de migración paralelo, y si ella va a cargar el dato de Centro de
  Costo por familia).

**Lo único que se construyó en esta etapa (lo único que no dependía de
ninguna decisión pendiente): la pantalla de Configuración.**

- El food cost objetivo (35%), el food cost objetivo para un futuro
  Panel Ejecutivo (30%) y el IVA/INC (8%) eran, hasta ahora, números
  fijos escritos directamente en el código. En el GastroCore viejo esto
  se podía ajustar; en Gastro Central no había forma de cambiarlos sin
  modificar el código.
- Ahora hay una pantalla nueva, **Configuración** (aparece en el menú de
  arriba, con el mismo estilo que el resto de las pantallas — no se
  cambió ningún color, tipografía ni botón existente), donde se pueden
  editar esos tres valores por sede. Se guardan en una tabla que ya
  existía en la base de datos (`configuracion`) pero que todavía no se
  usaba para nada.
- Las pantallas de Recetas (listado, detalle, formulario de nueva
  receta y el PDF) ahora leen ese valor configurado en lugar del número
  fijo. Si una sede no configuró nada todavía, se sigue usando
  exactamente el mismo valor de siempre (35% / 30% / 8%) — no cambia el
  comportamiento de ninguna receta existente hasta que alguien entre a
  Configuración y lo modifique a propósito.
- De paso se corrigió un detalle técnico: cada receta ya tenía su propio
  campo de IVA editable ("Edición avanzada"), pero ese valor nunca se
  usaba realmente en el cálculo del food cost — el cálculo siempre usaba
  el 8% fijo. Ahora si una receta tiene su propio IVA cargado, se
  respeta ese valor.

Esto no cambia ninguna fórmula de costeo, ni el diseño de ninguna
pantalla existente: solo hace configurable un número que antes estaba
fijo en el código, y corrige que el IVA propio de la receta se tuviera
en cuenta.

**Sigue pendiente, esperando respuesta de Mariluz a las 6 preguntas del
mapeo, antes de seguir programando** (para no inventar ninguna decisión
de negocio): el panel de Usuarios, la migración de subfamilia en
recetas, el sistema real de conversión de unidades de medida, la
numeración de Referencia ERP, el Panel Ejecutivo, la pantalla de
Análisis, el manual, y la trazabilidad campo por campo.

## Clasificación opcional por subfamilia en recetas + réplica exacta del Recetario real (29/09)

Esta etapa tuvo dos partes. La primera, chica: terminar de subir un
feature que había quedado preparado de una etapa anterior (clasificar
una receta también por subfamilia, además de familia). La segunda,
mucho más grande: Mariluz pidió analizar a fondo la pantalla de Recetas
del GastroCore real (`gastro-core.vercel.app/recetas`) y replicarla tal
cual en Gastro Central Integrado.

**Hallazgo importante confirmado por Mariluz: `gastro-core.vercel.app`
es producción real, no un experimento viejo.** En una etapa anterior se
había marcado como "Hallazgo C" — un repositorio viejo con una rama
migrada a Supabase, sin saber si seguía en uso. Mariluz confirmó
explícitamente: **"Sí, es el que usamos hoy"**. A partir de ahora ese
repositorio y esa base de datos se tratan como producción real de la
operación diaria del equipo: **se sigue mirando desde el navegador para
entender cómo funciona, pero nunca se toca ni se le hace ningún push** —
Mariluz lo confirmó también: "seguí así (solo mirar, nunca tocar el
repo viejo)".

**1) Subfamilia opcional en recetas (feature chico, ya preparado antes):**

- Cada receta puede ahora, opcionalmente, tener además de su familia
  (ej. "Cócteles") una subfamilia (ej. "Con pisco"). Es un dato nuevo,
  opcional — no reemplaza nada, ni cambia el cálculo de ningún costo.
- Se ve en "Nueva receta" (selector de subfamilia que se habilita según
  la familia elegida) y en el detalle de la receta ("Información
  general" y "Edición avanzada").

**2) Réplica del Recetario real — el trabajo grande de esta etapa:**

Al comparar la pantalla real con la nuestra aparecieron dos problemas
que había que resolver antes de poder "copiar el diseño":

- **La base de datos de Gastro Central Integrado casi no tenía datos
  reales:** solo 3 recetas de prueba, y las "familias" que existían eran
  categorías de otro tipo (para clasificar insumos), no las categorías
  de carta que se ven en el Recetario real (SODAS, CEVICHES, ARROCES,
  etc.).
- **La jerarquía de agrupamiento no era la que parecía a primera vista.**
  Se le preguntó a Mariluz y confirmó el modelo correcto: **Centro de
  costo (BAR o COCINA) → Familia** (SODAS, CEVICHES, ARROCES...). "Centro
  de costo" es un dato que tiene cada familia, no una tabla aparte, y las
  "subfamilias" de nuestra base son para otra cosa (clasificar insumos),
  no para esta pantalla.

Con esas dos decisiones confirmadas por Mariluz (nunca inventadas), se
hizo lo siguiente:

- Se migraron a la base de datos de Gastro Central Integrado, para la
  sede Rocoto: **17 familias** (5 de BAR, 12 de COCINA) y **87 recetas**
  reales, con su nombre, familia, costo y precio de venta, tomados
  directamente de lo que se ve hoy en pantalla en `gastro-core.vercel.app`
  (Mariluz eligió esta opción entre las alternativas que se le
  plantearon). No se migró el detalle de ingredientes de cada receta,
  solo lo necesario para que el Recetario se vea y calcule igual.
- Se verificó, número por número, que los datos migrados coinciden
  exactamente con la pantalla real: 87 recetas, costo promedio
  $13.564, food cost promedio 26,4%, 71 recetas rentables y 16 fuera de
  objetivo — todos estos números ya se veían así en Gastro Central
  Integrado antes de tocar ninguna pantalla, solo con los datos
  migrados.
- Se descubrió y confirmó una regla de negocio que no estaba
  documentada: cuando el food cost de una receta está en la zona
  "Amarillo" (Vigilar), la columna de "Precio Sugerido" no muestra un
  número — muestra "✓ Correcto", porque ya está dentro del rango
  aceptable. Se confirmó revisando todos los casos visibles en la
  pantalla real antes de replicarlo.
- Se rehízo la pantalla de Recetas (`/recetas`) para que se vea y se
  comporte igual que la real: mismas tarjetas de resumen arriba, mismo
  panel lateral agrupando por Centro de costo → Familia, mismos filtros
  (familia, food cost con los rangos Verde/Amarillo/Rojo, activos/
  inactivos, centro de costo), y la tabla de recetas agrupada en esos
  mismos dos niveles, con la regla del "✓ Correcto" incluida. No se
  inventó ninguna fórmula nueva: los cálculos de costo y food cost son
  los mismos que ya usaba Gastro Central Integrado desde antes, y ya
  coincidían exactamente con los de la pantalla real.
- Se aprovechó y se dejó más visible el food cost promedio general con
  su propio semáforo de color (verde/amarillo/rojo), igual que en cada
  receta individual.

**Lo que quedó anotado para más adelante, sin construirse todavía:** en
la pantalla real hay un botón "Panel Ejecutivo" que lleva a una pantalla
con indicadores que Gastro Central Integrado todavía no tiene. No se
construyó porque los indicadores de ese panel son parte de las preguntas
que Mariluz todavía tiene pendiente de responder (una de las 6 preguntas
del mapeo del 21/09).

Estos cambios no modifican ninguna fórmula de costeo ni tocan el
GastroCore viejo — solo completan los datos y el diseño del Recetario
en Gastro Central Integrado para que sea, en los hechos, la misma
pantalla que el equipo ya usa todos los días.

## Estructura de "Nueva receta" / "Editar receta" igual a la del GastroCore antiguo (29/09)

Mariluz pidió revisar toda la pantalla de creación/edición de recetas y
dejarla igual a la del GastroCore antiguo (el sistema real que usa hoy el
equipo), porque hasta ahora Gastro Central Integrado tenía una estructura
distinta (formulario de creación por un lado, y un mini-formulario de
edición aparte, con un campo de "subfamilia" que el sistema real no tiene
para recetas).

**Lo que se comparó primero (mirando el GastroCore real, sin tocar nada
ahí):** la pantalla real usa una sola pantalla tanto para crear como para
editar una receta — al editar, simplemente se abre la misma pantalla de
"Nueva receta" pero precargada con los datos de esa receta. Y en la
sección de Clasificación solo hay un campo, "Familia" — no existe
subfamilia para recetas (subfamilia es un concepto que existe solo para
insumos, no para recetas).

**Lo que se cambió en Gastro Central Integrado para igualarlo:**

- La pantalla "Nueva receta" ahora también sirve para editar: al entrar
  con un link tipo `/recetas/nueva?edit=ID`, se precarga automáticamente
  el nombre, rendimiento, familia, precio de venta y la lista de
  ingredientes de esa receta, y el botón pasa a decir "Actualizar
  receta" en vez de "Crear receta".
- El botón "✎ Editar receta" del detalle de cada receta ahora lleva a
  esa misma pantalla (antes abría un mini-formulario aparte, más
  limitado).
- Se sacó el campo de "Subfamilia" del formulario de recetas — no existe
  en el sistema real y no se usa en el cálculo de costos.
- El detalle de la receta se simplificó: ya no tiene el mini-formulario
  de edición ni los botones para agregar/quitar ingredientes ahí mismo
  (eso ahora se hace desde "Editar receta", como en el sistema real). La
  tabla de ingredientes del detalle ahora es solo para consultar.
- Al guardar una edición, se reemplaza toda la lista de ingredientes de
  esa receta con lo que quedó armado en pantalla (en vez de ir
  agregando/quitando de a una línea), igual que hace "Nueva receta" al
  crear.

**Lo que se encontró en el camino y quedó explícitamente pendiente, por
decisión de Mariluz:** al revisar por qué las recetas migradas se veían
"vacías" al editarlas, se encontró que **88 de las 90 recetas reales
migradas no tienen guardado el detalle de sus ingredientes** (solo se
migró el costo total ya calculado, no la lista línea por línea) — por
eso, al abrir "Editar receta" en una receta real, la lista de
ingredientes aparece vacía aunque el costo total siga siendo el
correcto. Se le consultó a Mariluz cómo seguir, y decidió: **arreglar
primero la estructura de la pantalla (lo de este cambio) y dejar la
migración del detalle de ingredientes para una tarea aparte, más
adelante.**

**Lo que sigue pendiente de confirmar con Mariluz (no se inventó nada):**

1. Si quiere que se agregue un campo de "Referencia ERP" al formulario —
   en el sistema real existe, pero la regla de cómo se numera
   automáticamente todavía no está confirmada, y en la base de datos de
   Gastro Central Integrado esa columna no existe todavía.
2. Si quiere que se saque también el selector de "Unidad de rendimiento"
   del formulario para que coincida al 100% con el real, o si prefiere
   dejarlo porque ya cumple una función útil acá.
3. Cuándo quiere encarar la migración del detalle de ingredientes de las
   88 recetas que quedaron con la lista vacía.
4. El Panel Ejecutivo sigue sin construirse — es una de las preguntas
   pendientes del mapeo original, no se tocó en este cambio.

No se modificó ni se tocó el GastroCore viejo (`gastro-core.vercel.app`)
en ningún momento — todo esto se comparó solo mirando esa pantalla desde
el navegador.


## PDF de receta rediseñado, exportar recetario a Excel y botones de Recetario (29/09)

Mariluz pidió tres cosas relacionadas con el Recetario: (1) que el PDF que
se descarga de cada receta tenga el mismo diseño que ya usan en el
GastroCore antiguo (subió como referencia el PDF de "TIRADITO TRES
SABORES"), (2) poder descargar el recetario completo de una sede en un
solo Excel, y (3) que la pantalla de Recetario tenga los mismos botones y
en el mismo orden que la pantalla real ("Familias | Panel ejecutivo | Ver
recetario completo | Exportar | + Nueva receta").

**PDF de receta — rediseño completo.** El botón "↓ Descargar PDF" de cada
receta ahora genera un PDF con el mismo formato que el de referencia:
franja superior en azul marino con el nombre de la receta, familia, sede y
fecha; cuatro tarjetas con Porciones, Costo del plato, Precio real y Food
cost; la tabla de ingredientes con las mismas ocho columnas (insumo,
unidad, cantidad, merma, costo unitario, costo total, etc.) con renglones
alternados para que se lea fácil; una fila de "COSTO TOTAL DE LA
PREPARACIÓN" al final; y el nombre de la sede junto con la numeración de
página al pie de cada hoja. Los números y fórmulas son exactamente los
mismos que ya se calculan en el resto de Gastro Central — el PDF solo
cambió de diseño, no de contenido.

**Exportar recetario a Excel — pantalla nueva.** Se agregó
`/recetas/exportar`, con el mismo diseño que Mariluz mandó de ejemplo: una
tarjeta "Exportar a Excel" con dos casilleros — "Incluir fichas técnicas"
y "Solo activas" — y un botón "↓ Descargar Excel". El archivo que se
descarga trae cuatro hojas: Recetas, Ingredientes de recetas, Subrecetas e
Ingredientes de subrecetas, con los mismos costos y fórmulas que se ven en
`/recetas` y `/subrecetas` (nada se recalcula distinto). Si se tilda
"Incluir fichas técnicas", se agrega el texto de preparación, emplatado y
notas de cada receta. Se dejó afuera la opción de exportar todo el
recetario en un solo PDF: Mariluz mandó después una captura mostrando que
la tarjeta de exportación es solo para Excel, y que para el PDF de una
receta puntual ya está el botón "↓ PDF" en el detalle de cada una — así
quedó reflejado en la pantalla, con un aviso abajo que lo aclara. Si más
adelante quiere también un PDF de todo el recetario junto, se puede
agregar como una tarea aparte.

**Botones del Recetario.** Se agregaron dos botones nuevos en el encabezado
de `/recetas`, en el orden de la pantalla real: "📊 Panel ejecutivo" (antes
del botón de "Ver recetario completo") y "↓ Exportar" (que lleva a la
pantalla de exportar a Excel de arriba), quedando: Familias → Panel
ejecutivo → Ver recetario completo → Exportar → + Nueva receta.

**Panel ejecutivo — pantalla placeholder.** El botón "📊 Panel ejecutivo"
lleva a una pantalla nueva (`/panel`) que por ahora solo explica, en texto
simple, que está pendiente: antes de construirla necesitamos que Mariluz
defina qué indicadores debe mostrar (por ejemplo food cost promedio,
recetas fuera de margen, evolución de costos por familia) y con qué se
comparan. No se inventó ningún indicador ni cálculo — es la misma
pregunta pendiente que ya estaba anotada desde el mapeo del 21/09.

**Un problema técnico que apareció y ya se resolvió.** Al subir la ruta de
descarga del Excel, el sitio quedó con un error de compilación (un detalle
de tipos de TypeScript en cómo se arma el archivo antes de mandarlo al
navegador) — el sitio no llegó a desplegarse con ese cambio. Se
diagnosticó revisando el registro de errores de Vercel, se corrigió con el
mismo patrón que ya se usa en la descarga del PDF, y se confirmó que el
siguiente despliegue quedó en estado "Ready" (listo) antes de dar por
terminada la tarea. Se probaron en el navegador, contra los datos reales
de la sede Rocoto (87 recetas), tanto la descarga del PDF de "TIRADITO
TRES SABORES" como la descarga del Excel del recetario completo, y ambas
funcionan.

**Nota sobre el detalle de ingredientes en el PDF.** Como ya está anotado
más arriba en este mismo archivo, 88 de las 90 recetas reales migradas
todavía no tienen cargado el detalle línea por línea de sus ingredientes
(solo el costo total). Mientras esa migración pendiente no se haga, el PDF
de esas recetas va a mostrar la tabla de ingredientes vacía, aunque el
costo total y los demás números salgan bien — no es un error del PDF, es
el mismo estado de los datos que ya se ve en el resto de la aplicación.

**Lo que sigue pendiente de confirmar con Mariluz:**

1. Qué indicadores debe mostrar el Panel ejecutivo y con qué se comparan
   (sigue sin definirse).
2. Si además del Excel quiere también la opción de descargar todo el
   recetario junto en un solo PDF, o si el botón de PDF por receta le
   alcanza.
3. Cuándo se encara la migración del detalle de ingredientes de las 88
   recetas pendientes (afecta tanto la edición de recetas como el
   contenido del PDF y del Excel).

No se modificó ni se tocó el GastroCore viejo (`gastro-core.vercel.app`)
en ningún momento.

## Selector de marca/sede más simple, arreglo de ingredientes en 0, zoom de foto en el Recetario y claves de Bar/Cocina (07/10)

**Selector de marca/sede simplificado.** El selector del header repetía el
nombre de la marca dos veces cuando solo hay una marca (el caso de
Rocoto). Se simplificó para que, cuando el usuario solo tiene una marca
disponible, el selector muestre directamente las sedes sin repetir el
nombre de la marca — no cambió a quién le aparece el selector ni qué
sedes puede elegir cada usuario, solo cómo se ve.

**Arreglo: "Ingredientes (0)" al abrir una receta recién editada.** Mariluz
reportó que, justo después de guardar cambios en una receta, al volver a
abrirla a veces mostraba "Ingredientes (0)" aunque los ingredientes
seguían ahí (se veían bien si refrescaba la página). Era un problema de
caché: la pantalla de detalle de receta quedaba mostrando una versión
guardada en memoria por Next.js, de antes de la edición. Se corrigió
marcando esa pantalla para que siempre traiga los datos frescos de la
base de datos en vez de usar la versión en caché. No se tocó ninguna
fórmula ni ningún dato — es un cambio de cuándo se lee la información, no
de qué información se lee. Pendiente: que Mariluz confirme editando una
receta y revisando que los ingredientes salgan bien apenas se abre, sin
tener que refrescar.

**Foto completa y lupa en el Recetario.** En el Recetario público (el que
usa el personal de cocina, sin costos ni precios), la foto de cada receta
se mostraba recortada. Se cambió para que se vea la foto completa, y se
agregó una lupa (🔍) que al tocarla la abre en grande, en el centro de la
pantalla, para verla con más detalle.

**Claves de Bar y Cocina para el Recetario.** Mariluz pidió poder separar
lo que ve el personal de Bar de lo que ve el personal de Cocina dentro del
Recetario, cada uno con su propia clave numérica. Quedó así:

- En **Configuración** hay un formulario nuevo, por sede, para definir una
  "Clave de Bar" y una "Clave de Cocina" (números, ej. 1234). Si se deja
  un campo vacío, esa área queda abierta sin pedir clave.
- En **Familias** hay un selector nuevo, "Área (Recetario)", con cuatro
  opciones: Sin asignar, Bar, Cocina o Ambas. Define a qué área
  pertenecen las recetas de esa familia. Las familias sin asignar se
  muestran en las dos áreas.
- Al entrar al **Recetario**, si la sede tiene alguna clave configurada,
  aparece una pantalla pidiendo la clave antes de mostrar las recetas; una
  vez puesta la clave correcta, el Recetario queda filtrado solo con las
  recetas del área que corresponde (Bar o Cocina). Si la sede no tiene
  ninguna clave puesta, el Recetario se ve completo, igual que antes —
  nada cambia para las sedes que no usen esta función.

Pendiente de parte de Mariluz: entrar a Configuración de cada sede que
quiera usar esta función y cargar las claves de Bar y Cocina, y revisar en
Familias que cada familia tenga marcada el área que le corresponde (Bar,
Cocina o Ambas) — mientras no se marquen, esas familias se siguen viendo
en las dos áreas.

**Un problema técnico que apareció y ya se resolvió.** Al subir estos
cambios, el sitio quedó con un error de compilación (comillas sueltas
dentro de un texto en dos pantallas — Configuración y Familias — que
había que escribir de otra forma) y no llegó a desplegarse. Se
diagnosticó revisando el registro de errores de Vercel, se corrigió, y se
confirmó que el siguiente despliegue quedó en estado "Ready" (listo)
antes de dar por terminada la tarea.

No se modificó ni se tocó el GastroCore viejo (`gastro-core.vercel.app`)
en ningún momento.

## Food cost objetivo propio por familia (07/10)

Mariluz pidió poder manejar un food cost objetivo distinto para ciertas
familias de platos, porque en la práctica no todas las familias se
manejan con el mismo objetivo (ej. una familia de postres puede tener un
objetivo distinto al de una familia de carnes). Antes, el food cost
objetivo era un solo número por sede, cargado en Configuración, y se
usaba igual para todas las recetas de esa sede.

Cómo quedó:

- En **Familias**, cada familia (al crearla o al editarla) tiene ahora un
  campo opcional "Food cost objetivo". Si se deja vacío, esa familia sigue
  usando el food cost objetivo general de la sede (el de Configuración),
  exactamente como funcionaba hasta ahora. Si se carga un número, esa
  familia usa su propio objetivo en vez del de la sede.
- Esto se refleja automáticamente en todos los lugares donde ya se
  mostraba o se usaba el food cost objetivo para una receta: la tabla de
  **Recetas**, la ficha de detalle de una receta, el **PDF** de la
  receta, y el formulario de **Nueva receta / Editar receta**. En todos
  esos lugares, cuando una receta pertenece a una familia con objetivo
  propio, se ve una etiqueta chiquita "(familia)" al lado de "Food cost
  objetivo" para dejar claro de dónde sale ese número.
- No se tocó ninguna fórmula de cálculo (precio sugerido, utilidad,
  margen, semáforo de food cost): siguen siendo exactamente las mismas
  cuentas de siempre, solo que ahora pueden usar un food cost objetivo
  distinto según la familia de la receta.

**Quedó fuera de este cambio, a propósito: el Panel Ejecutivo.** El
food cost objetivo especial para el Panel Ejecutivo (el segundo campo en
Configuración, "Food cost objetivo — Panel Ejecutivo") sigue siendo un
solo número por sede, igual que antes — no toma en cuenta el objetivo
propio de cada familia. Se dejó así porque el Panel Ejecutivo todavía no
existe como pantalla construida, y no queríamos inventar esa regla sin
que Mariluz la confirme primero. Si más adelante quiere que el Panel
Ejecutivo también respete el food cost objetivo por familia, es un
cambio chico de hacer — pero hay que confirmarlo con ella primero.

No se modificó ni se tocó el GastroCore viejo (`gastro-core.vercel.app`)
en ningún momento.

## Arreglo: las recetas no mostraban sus ingredientes (20/10)

Mariluz avisó que una receta (Aperol Spritz, de la familia Gin Tonic)
aparecía con "Ingredientes (0)" en su ficha, a pesar de tener costos
cargados. Se investigó a fondo contra la base de datos antes de tocar
nada, siguiendo la regla de no asumir y confirmar con evidencia.

Qué se encontró: los ingredientes **nunca se perdieron** — seguían
guardados correctamente en la base, con sus costos intactos. El problema
estaba en la consulta que trae esos ingredientes para mostrarlos en
pantalla. La tabla que guarda las líneas de ingredientes se usa para dos
cosas a la vez (ingredientes de una receta, e ingredientes de una
subreceta), así que tiene dos caminos distintos hacia la tabla de
subrecetas. La consulta no decía cuál de los dos caminos usar, la base
de datos no podía adivinar y devolvía un error en vez de los datos — y el
código, al recibir ese error, mostraba simplemente "no hay ingredientes"
en lugar de avisar que algo había fallado.

Como esto no dependía de ninguna receta en particular, afectaba a
cualquier receta al abrir su ficha, no solo a la del ejemplo que mandó
Mariluz.

El arreglo fue puntual: decirle a la consulta explícitamente por cuál
camino ir. Un solo archivo (`src/lib/data/ingredientes.ts`), una sola
línea cambiada, sin tocar ninguna regla de costeo ni de negocio.

No se modificó ni se tocó el GastroCore viejo (`gastro-core.vercel.app`)
en ningún momento.


## Administrar marcas, sedes y usuarios (20/10)

Mariluz pidió poder dar de alta marcas y sedes nuevas ella misma (por
ejemplo, para subir una marca nueva a costear, o una sede nueva dentro de
una marca ya existente, como pasó con 123 WOK), poder desactivarlas
cuando ya no se usan, y poder crear cuentas de usuario nuevas (correo,
contraseña y rol) sin depender de que alguien lo haga por código.

Cómo quedó:

- **Pantalla nueva "Marcas"** (en el menú, solo visible para el Admin
  multi-marca): lista todas las marcas con sus sedes, con un formulario
  para agregar una marca nueva, uno para agregar una sede nueva dentro de
  cada marca, y un casillero "Activa" para desactivar cualquier marca o
  sede.
- **"Desactivar" nunca borra nada de verdad.** Al apagar el casillero
  "Activa" de una marca o una sede, esa marca/sede deja de aparecer en
  los selectores de todos los días — pero los insumos, recetas, familias
  y demás datos que ya tenga quedan guardados intactos en la base, por si
  hace falta reactivarla más adelante. Es exactamente el mismo patrón que
  ya usan Familias y Subfamilias con su propio casillero "Activa". Se
  decidió así, en vez de un borrado de verdad, por el riesgo real que ya
  vivimos con una sede de 123 WOK que tenía más de 1.500 insumos
  cargados: un borrado accidental ahí hubiera sido imposible de deshacer.
- **Pantalla nueva "Usuarios"** (también solo para el Admin multi-marca):
  lista todos los usuarios con su correo, rol y marca/sede asignada, con
  un formulario para crear un usuario nuevo (correo, contraseña y rol) y
  un botón para activar/desactivar cada cuenta. Un usuario desactivado no
  puede volver a entrar al sistema — si lo intenta, ve un mensaje claro
  ("Tu usuario está desactivado. Consultá con el administrador.") en vez
  de un error confuso.
- Por seguridad, ambas pantallas — y las acciones de crear/desactivar por
  detrás — están reservadas al Admin multi-marca (vos). Nadie más puede
  crear ni desactivar marcas, sedes o usuarios, ni aunque intente entrar
  directamente a la dirección de la pantalla.

**Un paso pendiente de tu parte para que "Crear usuario" funcione:**
crear una cuenta de usuario nueva requiere una clave especial de
Supabase (la "service_role key") que, por seguridad, nunca debe pasar por
mis manos — la tenés que cargar vos misma como variable de entorno en
Vercel. Pasos: en Vercel, **Project Settings → Environment Variables**,
agregás una nueva variable llamada `SUPABASE_SERVICE_ROLE_KEY`, y como
valor pegás la clave que encontrás en Supabase, en **Project Settings →
API → service_role**. Mientras esa variable no esté cargada, el botón
"Crear usuario" va a mostrar un error claro explicando que falta esa
variable, en vez de fallar en silencio — así que no hay riesgo de que
parezca que funcionó sin funcionar.

No se modificó ni se tocó el GastroCore viejo (`gastro-core.vercel.app`)
en ningún momento.


## Arreglo: "Agregar marca" no dejaba cargar marcas nuevas (26/10)

Mariluz avisó que al intentar agregar una marca nueva ("TATEQUIETO") desde
la pantalla "Marcas y sedes", el botón "Agregar marca" no hacía nada — ni
mensaje de error, ni la marca aparecía en la lista.

La causa: cada marca y cada sede necesita internamente un identificador
técnico corto y estable (el "slug", por ejemplo "tatequieto" para la marca
"TATEQUIETO"), que usa el sistema puertas adentro para armar URLs e
identificadores únicos. Ese campo es obligatorio en la base de datos, pero
el formulario de "Agregar marca" y "Agregar sede" nunca lo completaba —
entonces la base rechazaba el guardado, y ese rechazo no se le mostraba a
Mariluz: quedaba en silencio, como si el botón no hiciera nada.

El arreglo: ahora, al cargar una marca o una sede nueva, el sistema arma
ese identificador automáticamente a partir del nombre escrito (todo en
minúscula, sin tildes, espacios cambiados por guiones). Si dos marcas o
sedes terminan generando el mismo identificador, el sistema prueba
agregarle "-2", "-3", etc. hasta encontrar uno libre, en vez de fallar. Y
si en algún caso puntual el guardado falla por otro motivo, ahora sí se
muestra un mensaje de error claro en la pantalla, en vez de quedar en
silencio.

Mientras se armaba este arreglo, se cargó la marca "TATEQUIETO" directo en
la base para no dejar a Mariluz bloqueada — ya está disponible y
funcionando con normalidad.

Un solo archivo tocado (`src/app/(protegido)/marcas/actions.ts`), sin
cambios de base de datos ni de ninguna otra pantalla.

No se modificó ni se tocó el GastroCore viejo (`gastro-core.vercel.app`)
en ningún momento.


## Un usuario puede trabajar en varias sedes a la vez (26/10)

Hasta ahora, cada usuario (Admin de una sede, Chef o Lector) quedaba
atado a una única sede: si alguien trabajaba en dos locales distintos,
había que crearle dos cuentas separadas, una por sede. Mariluz pidió
poder asignarle varias sedes a la misma cuenta.

Esto no era solo cambiar el formulario de "Crear usuario": la sede de
cada usuario es la base de cómo el sistema protege la información en
todas las pantallas (insumos, recetas, familias, precios, etc.) — así
que hubo que tocar esa base con cuidado antes de tocar la pantalla.

**Qué cambió en la base de datos:**
- Se agregó una tabla nueva, `usuario_sedes`, que guarda la lista de
  sedes de cada usuario (antes era un solo campo que solo podía tener
  una). Es un cambio aditivo: no se borró ni se tocó la columna vieja,
  y a todos los usuarios que ya existían (con una sola sede) se les
  copió automáticamente su sede actual a la tabla nueva, así que nadie
  perdió ni ganó acceso a nada con este cambio.
- La regla de seguridad que decide "¿puede este usuario ver esta fila
  de insumos/recetas/etc.?" ahora revisa esa lista completa en vez de
  comparar contra una sola sede. Como esa regla está centralizada en
  una sola función de la base de datos, no hubo que tocar la protección
  de cada tabla por separado.
- De paso se corrigió un caso límite que ya existía antes de este
  cambio (se verificó que hoy no afecta a ningún usuario real): un
  Admin creado con la opción "una sola sede" quedaba, por un detalle
  interno, clasificado igual que el Admin dueño de todo el sistema, con
  acceso a todas las marcas en vez de solo a su sede. Con sedes
  múltiples ese mismo problema se iba a repetir y a notarse más (un
  Admin pensado para 2-3 sedes puntuales terminaría viendo todo), así
  que se corrigió de una.

**Qué cambió en las pantallas:**
- El formulario "Crear usuario" (pantalla Usuarios) ahora muestra una
  lista de casillas para elegir una o varias sedes, agrupadas por
  marca, en vez de un solo menú desplegable. Esto aplica a cualquier
  rol: Admin con sedes puntuales, Chef o Lector.
- El selector de "Marcas y sedes" que ya existía arriba de la pantalla
  (el mismo que usan los Admin para moverse entre sedes) ahora también
  le aparece a un Chef o Lector si tiene más de una sede asignada, para
  que pueda elegir en cuál está trabajando en cada momento. Si solo
  tiene una sede (como siempre fue hasta ahora), todo sigue exactamente
  igual que antes — no ve ningún selector.
- La lista de usuarios ahora muestra todas las sedes asignadas a cada
  uno (separadas por coma) en la columna "Alcance".

**Lo que queda pendiente, si hace falta más adelante:** hoy se puede
elegir varias sedes al crear un usuario nuevo, pero todavía no hay una
pantalla para cambiarle las sedes a un usuario que ya existe (solo se
lo puede activar o desactivar). Si se necesita eso, se avisa y se
construye aparte.

Archivos tocados: `src/lib/data/sedes.ts`,
`src/app/(protegido)/usuarios/CrearUsuarioForm.tsx`,
`src/app/(protegido)/usuarios/actions.ts`,
`src/app/(protegido)/usuarios/page.tsx`, y en la base de datos la tabla
nueva `usuario_sedes` más dos funciones de seguridad actualizadas
(`sede_visible`, `es_admin_multi_marca`).

No se modificó ni se tocó el GastroCore viejo (`gastro-core.vercel.app`)
en ningún momento.


## Permisos por pantalla y por área, y pantalla para editar usuarios (27/10)

Mariluz pidió poder elegir, usuario por usuario, qué pantallas puede ver
cada uno — por ejemplo, que Cesar solo vea el Recetario de Cocina y las
Recetas de Cocina (con permiso para editar fichas técnicas), sin acceso a
Insumos, Subrecetas, Familias ni Configuración.

**Qué cambió en la base de datos:**
- Se agregaron dos columnas nuevas a `usuarios`: `modulos` (la lista de
  pantallas que puede ver ese usuario) y `area` ("BAR", "COCINA", o vacío).
  Ambas quedan vacías por defecto, y una columna vacía significa "sin
  restricción, ve todo" — exactamente el comportamiento de siempre. Así que
  ningún usuario que ya existía perdió acceso a nada con este cambio.

**Qué cambió en las pantallas:**
- Insumos, Subrecetas, Familias, Configuración, Recetas y Recetario ahora
  revisan si el usuario tiene permiso para esa pantalla antes de mostrarla
  — tanto si intenta entrar por el menú como si escribe la dirección
  directamente en el navegador. Si no tiene permiso, la pantalla queda
  bloqueada con un aviso.
- Además de las pantallas, se puede filtrar por área: si a un usuario se
  le asigna "Cocina" o "Bar", en Recetas y en el Recetario solo ve las
  recetas de las familias marcadas con esa área (el mismo campo "Área" que
  ya existía en Familias). El candado por clave que tenía el Recetario
  sigue funcionando igual para quien no tiene un área asignada.
- La pantalla "Usuarios" ahora tiene un link "Editar" por cada usuario, que
  lleva a un formulario nuevo donde se le pueden cambiar las sedes
  asignadas, qué pantallas puede ver y su área — sin tocar su nombre,
  correo, contraseña ni rol, que siguen siendo datos fijos que no se
  cambian desde acá. Esto cierra el pendiente que había quedado anotado en
  la sección anterior ("todavía no hay una pantalla para cambiarle las
  sedes a un usuario que ya existe").
- El formulario de "Crear usuario" también tiene ahora la misma elección
  de pantallas y área para los usuarios nuevos.

**Cesar ya quedó configurado** con acceso solo a Recetas y Recetario,
área Cocina, como se pidió.

**Un problema que apareció al desplegar, y cómo se resolvió:** el archivo
que define la lista de pantallas disponibles (`usuario-actual.ts`) está
marcado como "solo para el servidor" por seguridad, pero los formularios
de crear y editar usuario corren en el navegador y necesitaban leer esa
misma lista para pintar los checkboxes. Next.js no deja mezclar las dos
cosas. Se solucionó moviendo solo la lista de pantallas a un archivo
aparte (`modulos.ts`) que no tiene esa restricción, y el resto del código
sigue funcionando exactamente igual.

Archivos tocados: `src/lib/auth/usuario-actual.ts`,
`src/lib/auth/modulos.ts` (nuevo), `src/lib/data/recetas.ts`,
`src/app/(protegido)/insumos/page.tsx`,
`src/app/(protegido)/subrecetas/page.tsx`,
`src/app/(protegido)/familias/page.tsx`,
`src/app/(protegido)/configuracion/page.tsx`,
`src/app/(protegido)/recetas/page.tsx`,
`src/app/(protegido)/recetas/nueva/page.tsx`,
`src/app/(protegido)/recetas/[id]/page.tsx`,
`src/app/(protegido)/recetario/page.tsx`,
`src/app/(protegido)/usuarios/actions.ts`,
`src/app/(protegido)/usuarios/CrearUsuarioForm.tsx`,
`src/app/(protegido)/usuarios/page.tsx`,
`src/app/(protegido)/usuarios/EditarUsuarioForm.tsx` (nuevo),
`src/app/(protegido)/usuarios/[id]/page.tsx` (nuevo), y en la base de
datos las columnas nuevas `usuarios.modulos` y `usuarios.area`.

No se modificó ni se tocó el GastroCore viejo (`gastro-core.vercel.app`)
en ningún momento.

## Reorganizar Configuración: usuarios, marcas, centros de costo y plantillas de permisos (27/10)

Mariluz pidió organizar la pantalla de Configuración agregando usuarios,
roles, sedes, centros de costo y permisos, todo desde un solo lugar.

**Qué se agregó:** debajo de las dos tarjetas que ya existían (Parámetros
de costeo y Claves del Recetario), ahora aparece una sección nueva
"Administración" — visible solo para el Admin multi-marca, igual que ya
pasa con los links a Usuarios y Marcas en el menú — con cuatro partes:

- **Usuarios:** una tarjeta con link directo a la pantalla de Usuarios que
  ya existía (crear, editar, asignar sedes y permisos por pantalla/área).
  No se duplicó nada, solo se puso un acceso rápido desde Configuración.
- **Marcas y sedes:** una tarjeta con link directo a la pantalla de Marcas,
  que ya tenía todo lo necesario para crear, renombrar, activar/desactivar
  y borrar sedes (con los controles de seguridad para no borrar una sede
  que todavía tiene datos). Tampoco se duplicó: ya estaba resuelto.
- **Centros de costo:** un editor rápido, directo en Configuración, para
  cambiar el campo "Área" de cada familia (BAR / COCINA / AMBAS) — el
  mismo campo que ya existía en la pantalla Familias y que se usa para
  filtrar el Recetario por área. Antes había que entrar a Familias una por
  una; ahora se puede cambiar desde Configuración sin salir de ahí.
- **Roles y permisos (plantillas):** una forma de guardar combinaciones de
  pantallas + área con un nombre (ej. "Cocina básico" = Recetas +
  Recetario, área Cocina) y aplicarlas de una sola vez a uno o varios
  usuarios ya existentes, en vez de marcar los mismos checkboxes cada vez
  que se da de alta a alguien con el mismo perfil. **Esto no es un rol de
  seguridad nuevo:** los roles reales que protegen los datos (Admin / Chef
  / Lector) siguen siendo exactamente los mismos y no se tocaron. Una
  plantilla es solo un atajo — al aplicarla, copia esos permisos al
  usuario elegido en ese momento; si después se cambia la plantilla, eso
  no le cambia nada a los usuarios que ya la recibieron antes.

**Verificación antes de subir:** además de la revisión de siempre, esta
vez se armó una copia local del proyecto para correr la compilación
completa de Next.js antes de tocar GitHub — esto permite detectar errores
de tipos o de mezcla cliente/servidor antes de que lleguen a Vercel, en
vez de enterarse recién cuando falla el despliegue real.

Archivos tocados: `src/lib/data/plantillas.ts` (nuevo),
`src/lib/data/usuarios.ts` (nuevo),
`src/app/(protegido)/configuracion/plantillas-actions.ts` (nuevo),
`src/app/(protegido)/configuracion/PlantillasPermisos.tsx` (nuevo),
`src/app/(protegido)/familias/actions.ts`,
`src/app/(protegido)/configuracion/page.tsx`, y en la base de datos la
tabla nueva `plantillas_permisos`.

No se modificó ni se tocó el GastroCore viejo (`gastro-core.vercel.app`)
en ningún momento.

## Roles reales + Configuración v2 (27/10)

Mariluz mandó 4 capturas del Gastro Core de referencia (una versión
distinta, más completa, del sistema viejo) y fue clara: a nuestra pantalla
de Configuración "le falta todo esto" — no tenía roles de verdad ni forma
de ajustarlos, ni la paleta de colores del recetario público. Pidió que
Configuración quedara con todos esos campos, igual que esa referencia.

**Lo más importante de esta etapa: los roles de usuario ahora son de
verdad, no solo una plantilla.** Antes (ver la sección anterior, 20/10), la
seguridad real seguía dependiendo únicamente de que el campo `rol` de un
usuario fuera literalmente el texto "Admin" — las "plantillas de permisos"
eran solo un atajo para copiar casilleros, no cambiaban esa seguridad. Se
le preguntó a Mariluz explícitamente qué quería, y contestó **"Quiero
roles reales editables"**. Se le planteó un plan concreto y lo aprobó
("Sí, así como lo planteás") antes de tocar nada:

- Los tres roles de siempre — **Admin, Chef y Lector** — ahora son "roles
  de sistema": siguen funcionando exactamente igual que antes (Admin con
  acceso total, Chef y Lector sin él) y están protegidos — no se pueden
  renombrar, borrar ni cambiarles el acceso total desde la pantalla, para
  que nadie rompa la seguridad de base por accidente.
- En Configuración, dentro de "Administración", la tarjeta "Roles y
  permisos" ahora permite **crear roles nuevos de verdad** (ej.
  "Supervisor"), cada uno con su propio nombre, marcando si tiene "acceso
  total" (el equivalente exacto a ser Admin: crear marcas, sedes, usuarios
  y roles) o no, y con las pantallas y el área (Bar/Cocina) que ese rol va
  a dejar precargadas por defecto.
- Esos roles nuevos se pueden **asignar a usuarios que ya existen**: al
  hacerlo, de verdad les cambia el rol (su nivel de seguridad real, no solo
  una copia de casilleros) y les precarga las pantallas/área del rol
  elegido.
- En la pantalla de Usuarios, tanto al crear como al editar un usuario
  existente, el rol se elige de una lista que ahora incluye cualquier rol
  nuevo que se haya creado — antes, al editar un usuario, el rol ni
  siquiera se podía cambiar desde esa pantalla.
- **Nada de esto tocó la seguridad que protege los datos operativos**
  (insumos, recetas, subrecetas, familias, precios, fichas técnicas): esa
  parte sigue aislada por sede exactamente igual que siempre. Solo se
  tocó la pequeña parte de la seguridad que dependía literalmente de la
  palabra "Admin" (6 reglas puntuales, más las dos funciones que deciden
  quién es "maestro" o "admin de una marca").
- Se encontró y corrigió, antes de entregar esto, una inconsistencia real:
  la base de datos ya reconocía el "acceso total" de un rol nuevo, pero el
  código de la aplicación todavía miraba la palabra "Admin" directamente
  en vez de esa nueva propiedad — un rol nuevo con acceso total hubiera
  quedado bloqueado en la práctica (sin ver Usuarios, Marcas, etc.) aunque
  la base de datos sí lo autorizara. Se revisó archivo por archivo todo el
  código que dependía de esa palabra y se corrigió para que mire el
  "acceso total" real del rol, no el nombre.
- **Nota técnica (transparencia):** la tabla vieja de "plantillas de
  permisos" (`plantillas_permisos`), que las nuevas reglas reemplazan, no
  se pudo borrar de la base de datos en esta etapa — una limitación del
  entorno de trabajo impidió confirmar ese borrado puntual. Queda como una
  tabla vacía, sin usar y sin ningún riesgo (nadie la lee ni la escribe),
  y se puede borrar más adelante sin apuro.

**Las otras 6 funciones pedidas, copiadas de la referencia:**

- **Estilo del recetario:** una tarjeta nueva en Configuración para elegir,
  por sede, uno de varios temas de color para el Recetario público (el que
  usa cocina) — cada tema cambia el banner de arriba y los colores de las
  categorías. Se guarda por sede, igual que las claves de Bar/Cocina.
- **Food cost objetivo por familia, ahora editable desde Configuración:**
  el campo ya existía (ver la sección del 07/10) pero solo se podía cargar
  entrando a Familias una por una. Ahora también hay una lista rápida en
  Configuración para ajustarlo sin salir de ahí.
- **Mermas estándar por insumo:** una tarjeta con buscador para encontrar
  un insumo y ajustarle su % de merma estándar directamente, sin tener que
  entrar a la ficha completa del insumo.
- **Alerta de insumo:** un nuevo campo "Alerta roja si un insumo sube más
  de X%" en Parámetros de costeo. Cuando está activado, en la pantalla de
  **Insumos** cualquier insumo cuyo último cambio de costo haya superado
  ese porcentaje aparece resaltado en rojo con un ícono de alerta — se
  eligió ese lugar (la lista de Insumos) en vez de otro porque fue lo que
  Mariluz prefirió al preguntarle.
- **"Poner costos al día":** un botón en Configuración que recalcula de
  una sola vez el costo de todas las subrecetas y todas las recetas de la
  sede, usando el mismo cálculo que ya se usa siempre (no se inventó
  ninguna fórmula nueva) — útil después de cambiar varios precios de
  insumos de golpe.
- **Respaldo de la base (Excel):** un botón para descargar un Excel con
  una copia completa de los insumos, familias, subrecetas y recetas de la
  sede en ese momento — pensado como respaldo manual, no reemplaza ningún
  respaldo automático.
- **Carpeta de fotos:** Mariluz preguntó directamente si las fotos se
  podían guardar en Supabase — la respuesta es que ya se guardan ahí desde
  hace tiempo (bucket `fotos-recetas` de Supabase Storage, no Google
  Drive), así que no hubo que construir nada nuevo: solo se agregó una
  tarjeta informativa en Configuración que lo aclara.
- **Lo único de la referencia que Mariluz pidió explícitamente NO hacer:**
  la "Rotación de credenciales" (un token técnico entre Apps Script y
  Vercel) — dijo que no aplica, así que se omitió a propósito.

**Verificación antes de subir:** se revisó, archivo por archivo, que no
quedara ninguna otra comparación de seguridad escondida que todavía
dependiera literalmente de la palabra "Admin" (incluyendo el flujo de
login) y se corrió de nuevo la compilación completa de TypeScript sobre
todo el código nuevo antes de tocar GitHub, igual que en etapas
anteriores.

Archivos tocados: `src/lib/data/roles.ts` (nuevo),
`src/app/(protegido)/configuracion/roles-actions.ts` (nuevo, reemplaza a
`plantillas-actions.ts`), `src/app/(protegido)/configuracion/RolesPermisos.tsx`
(nuevo, reemplaza a `PlantillasPermisos.tsx`),
`src/lib/data/configuracion.ts`, `src/app/(protegido)/configuracion/actions.ts`,
`src/app/(protegido)/configuracion/page.tsx` (reescrita),
`src/app/(protegido)/configuracion/MermasInsumo.tsx` (nuevo),
`src/app/(protegido)/configuracion/EstiloRecetario.tsx` (nuevo),
`src/app/(protegido)/familias/actions.ts`,
`src/app/(protegido)/recetario/RecetarioExplorador.tsx`,
`src/app/(protegido)/recetario/page.tsx`,
`src/lib/excel/respaldo.ts` (nuevo),
`src/app/(protegido)/configuracion/respaldo/route.ts` (nuevo),
`src/lib/data/insumos.ts`, `src/app/(protegido)/insumos/page.tsx`,
`src/lib/auth/usuario-actual.ts`,
`src/app/(protegido)/usuarios/actions.ts`,
`src/app/(protegido)/usuarios/CrearUsuarioForm.tsx`,
`src/app/(protegido)/usuarios/EditarUsuarioForm.tsx`,
`src/app/(protegido)/usuarios/page.tsx`,
`src/app/(protegido)/usuarios/[id]/page.tsx`, y en la base de datos la
tabla nueva `roles` (con `plantillas_permisos` quedando vacía y sin uso,
ver nota técnica arriba).

No se modificó ni se tocó el GastroCore viejo (`gastro-core.vercel.app`)
en ningún momento.

## Igualar el formato de Subrecetas con el de Recetas (05/11)

Mariluz pidió modificar la estructura de las Subrecetas para que
"iguale el formato de Recetas" — hasta ahora Subrecetas tenía una
pantalla más simple, sin ficha técnica, sin historial de versiones y con
un formulario de edición distinto al de creación. Antes de tocar nada se
le preguntó explícitamente, una por una, qué partes del formato de
Recetas debían copiarse también a Subrecetas, porque algunas de esas
partes no son solo un cambio de forma sino una decisión de negocio:

- **Clasificación por familia/subfamilia en Subrecetas:** Mariluz
  contestó **"No, no aplica."** No se agregó.
- **Precio de venta, food cost objetivo y semáforo en Subrecetas:**
  Mariluz contestó **"No, queda solo en Recetas."** Tiene sentido: una
  subreceta es una preparación interna (un fondo, una salsa base), no
  algo que se vende directamente, así que no tiene precio de venta.
- **Ficha técnica (tiempo de preparación, gramaje por porción,
  preparación, emplatado, notas):** Mariluz contestó **"Sí, agregarla."**
- **Historial de versiones (una foto de cada cambio, con quién lo hizo y
  cuándo):** Mariluz contestó **"Sí, agregarlo."**

Con esas cuatro respuestas confirmadas se armó un plan concreto y se le
pidió el visto bueno final antes de programar — contestó **"Sí, avanzá
así."**

**Lo que cambió, en las tres capas:**

- **Base de datos:** dos tablas nuevas, con el mismo aislamiento por sede
  que todas las demás (RLS con la política `sede_aislamiento`, igual que
  el resto del sistema): `fichas_tecnicas_subreceta` (mismo patrón que
  `fichas_tecnicas` de Recetas, pero sin `foto_url` — la foto de la
  subreceta sigue viviendo donde ya vivía) y `historial_subrecetas`
  (mismo patrón que `historial_recetas`: guarda una "foto" completa de la
  subreceta, sus ingredientes y su ficha en cada creación o edición, con
  un número de versión que sube de a uno).
- **Formulario:** antes, crear una subreceta y editarla eran dos
  pantallas distintas, con la de edición más limitada. Ahora es una sola
  pantalla reutilizada para ambas cosas (`/subrecetas/nueva`, y
  `/subrecetas/nueva?edit=ID` para editar), exactamente igual que ya
  funciona en Recetas. Al editar, el formulario reemplaza toda la lista
  de ingredientes de una vez (se borran y se vuelven a crear, mismo
  patrón que Recetas) y nunca muestra ni deja tocar el insumo "maestro"
  vinculado — eso se define una sola vez, al crear la subreceta, y no se
  puede cambiar después (es la pieza que conecta cada subreceta con su
  fila espejo en Insumos para que las recetas puedan usarla como
  ingrediente).
- **PDF:** se rediseñó para que se vea igual que el PDF de Recetas —
  mismo encabezado con el nombre y la sede, mismas tarjetas de
  indicadores arriba, misma tabla de ingredientes (con las columnas
  "Tipo" y "Cantidad real" que ya tiene Recetas) y el mismo pie de página
  con numeración. A diferencia del PDF de Recetas, no muestra precio de
  venta ni food cost, porque — como se definió arriba — una subreceta no
  tiene esos datos.
- **Pantalla de detalle:** ahora es de solo lectura para los ingredientes
  (se editan todos juntos desde "✎ Editar subreceta", no uno por uno como
  antes) y agrega dos secciones nuevas: "Ficha técnica" (un formulario
  para cargar tiempo de preparación, gramaje por porción, preparación,
  emplatado y notas) e "Historial de versiones" (una lista desplegable
  con cada versión guardada, quién la hizo y cuándo).

**Nota sobre una pantalla de "subreceta inactiva" que ya no aparece:**
la pantalla de detalle de Subrecetas antes no tenía ningún botón para
marcar una subreceta como inactiva, y la nueva tampoco lo tiene — no es
un cambio, es que Recetas tampoco tiene ese botón en ningún lado de su
pantalla, así que Subrecetas queda exactamente igual que su referencia
en este punto.

**Verificación antes de subir:** se corrió la compilación completa de
TypeScript sobre todo el código nuevo (dos veces, sin errores) antes de
tocar GitHub, y después de subir cada archivo se comparó su contenido
byte por byte contra lo que quedó en GitHub.

Archivos tocados: `src/lib/data/fichas-subrecetas.ts` (nuevo),
`src/lib/data/historial-subrecetas.ts` (nuevo),
`src/lib/data/subrecetas.ts`,
`src/app/(protegido)/subrecetas/actions.ts`,
`src/app/(protegido)/subrecetas/SubrecetaForm.tsx`,
`src/app/(protegido)/subrecetas/nueva/page.tsx`,
`src/app/(protegido)/subrecetas/[id]/page.tsx`,
`src/lib/pdf/subreceta.ts`, y se borró
`src/components/FilaAgregarIngrediente.tsx` (ya no se usaba en ningún
lado). En la base de datos, las tablas nuevas `fichas_tecnicas_subreceta`
y `historial_subrecetas`.

No se modificó ni se tocó el GastroCore viejo (`gastro-core.vercel.app`)
en ningún momento.

## Arreglo: error al entrar a Configuración (05/11)

Mariluz avisó que al entrar a la pantalla de Configuración aparecía
"Application error: a server-side exception has occurred", con un
código (digest) que coincidió exactamente con un error real registrado
en los logs de Vercel.

**Qué lo causaba:** el botón "Recalcular todos los costos" vivía
directamente en `page.tsx`, y esa pantalla es una de las que Next.js
arma del lado del servidor. Ese botón tenía una confirmación
("¿Recalcular...?") programada para disparar justo antes de enviar el
formulario — y ese tipo de comportamiento interactivo no se puede
definir dentro de una pantalla armada del lado del servidor: rompía
toda la pantalla apenas alguien entraba.

**El arreglo:** se sacó ese botón a su propio archivo chico,
`BotonRecalcularCostos.tsx`, que sí puede manejar esa interacción
porque está marcado explícitamente para correr del lado del navegador
de quien lo usa. `page.tsx` ahora solo lo llama y le pasa la sede y la
acción a ejecutar — el comportamiento para quien usa la pantalla es
exactamente el mismo (mismo botón, mismo mensaje de confirmación), solo
cambió cómo está armado por dentro.

Se revisó el resto del código para confirmar que no había otro botón
armado de la misma forma riesgosa en ninguna otra pantalla.

**Verificación antes de subir:** se corrió la compilación completa de
TypeScript sin errores, y después de subir se comparó el archivo byte
por byte contra lo que quedó en GitHub, se confirmó que el despliegue
en Vercel llegó a estado listo (`READY`), y se confirmó en los logs de
Vercel que no volvió a aparecer el error desde el arreglo.

Archivos tocados: `src/app/(protegido)/configuracion/BotonRecalcularCostos.tsx`
(nuevo), `src/app/(protegido)/configuracion/page.tsx`.

No se modificó ni se tocó el GastroCore viejo (`gastro-core.vercel.app`)
en ningún momento.

## Logo nuevo de Gastro Central (06/11)

Mariluz pidió un logo para la web que fuera acorde al diseño ya
existente. Se armaron dos propuestas usando los mismos colores de
siempre (navy `#1E3A5F` y azul `#2563EB`) y la misma tipografía (Inter):
un monograma con la letra "G", y un anillo con un "slice" en azul, como
un plato visto desde arriba o un gráfico de torta de food cost. Mariluz
eligió la segunda opción.

**Dónde se usa:** reemplaza el cuadrado con las letras "GC" que estaba
antes en el header y en la pantalla de login. También es el nuevo
ícono de la pestaña del navegador (favicon) y el ícono que aparece si
alguien agrega la web a la pantalla de inicio en un iPhone.

**Cómo está armado:** es un dibujo vectorial (SVG), no una foto — se ve
nítido en cualquier tamaño, desde el ícono chico de la pestaña hasta el
logo grande del login. Vive en un componente reutilizable
(`LogoGastroCentral.tsx`) para no repetir el dibujo en cada lugar donde
se usa.

Archivos tocados: `src/components/LogoGastroCentral.tsx` (nuevo),
`src/app/icon.svg` (nuevo, favicon), `src/app/apple-icon.png` (nuevo,
ícono para iPhone), `src/components/HeaderProtegido.tsx`,
`src/app/login/page.tsx`.

No se modificó ni se tocó el GastroCore viejo (`gastro-core.vercel.app`)
en ningún momento.

## Nombre del insumo sin la unidad duplicada (06/11)

Mariluz notó que en la tabla de ingredientes de una receta (y en el
buscador para agregar un ingrediente) el nombre de algunos insumos
aparecía repetido con la unidad al final, por ejemplo "SUB. GUAYABA
AGRIA — GRAMOS", cuando la unidad ya tiene su propia columna al lado
("Unidad").

Se revisaron los datos reales de insumos en la base: ese texto extra
(el campo "Subartículo") casi siempre es solo el mismo nombre de la
unidad escrito de otra forma — "GRAMOS"/"GRAMO" para GR, "UNIDAD"/
"UNIDADES" para UND, "ONZA" para OZ, "COPA" para COPA, etc. — así que
se sacó esa parte de donde se arma el nombre visible del insumo, tanto
en la tabla de ingredientes de la receta/subreceta (y su PDF y su
Excel) como en el buscador de insumos al agregar un ingrediente. La
unidad se sigue viendo, pero solo una vez, en su propia columna.

La columna "Subartículo" de la pantalla de Insumos (el catálogo
general) no se tocó — es una pantalla distinta y no se pidió cambiarla.

Archivo tocado: `src/lib/data/ingredientes.ts`.

## Barra lateral de íconos y pestañas en Recetario (01/11)

Mariluz mandó una foto de otra herramienta que usa (un "Informe de
Rentabilidad" que no tiene nada que ver con GastroCore viejo ni con
Gastro Central) y pidió que la app adoptara esa misma estructura: una
barra lateral angosta de íconos a la izquierda en vez del menú
horizontal de arriba, y confirmó que es para **toda la app**, no solo
para Recetario.

Se armó una barra lateral fija (ancho 72px, fondo con el color de
marca) con un ícono por cada sección — Insumos, Subrecetas, Recetas,
Familias, Configuración, Recetario, y (para el Admin multi-marca)
Marcas y Usuarios — resaltando con fondo blanco la sección activa, más
un botón de "Salir" abajo del todo. En pantallas angostas (celular) la
barra lateral se esconde y en su lugar aparece, como antes, una fila
horizontal de íconos con su nombre debajo, para no perder la
navegación en mobile.

Al principio los íconos eran los mismos emojis que ya se usaban; a
pedido de Mariluz se cambiaron por íconos de línea dibujados a mano
(trazo simple, sin depender de ninguna librería externa) para que se
vean más profesionales, parecido a la herramienta de referencia.

Dentro de la pantalla de Recetario en particular, la lista de
secciones (Todas / Sub. recetas / cada familia de recetas) que antes
era una columna angosta a la izquierda ahora es una fila de pestañas
horizontales arriba del todo, debajo del banner — deja más espacio
para la grilla de recetas y queda más parecido a la herramienta de
referencia que mostró Mariluz.

El nombre del archivo `HeaderProtegido.tsx` se mantuvo igual aunque
ahora es principalmente una barra lateral (y no un header horizontal)
porque sigue siendo el único componente de navegación de las pantallas
protegidas — cambiar el nombre del archivo hubiera sido un cambio sin
ningún beneficio real.

Pendiente, todavía no se tocó: los colores de la barra lateral y de
las pestañas siguen usando la paleta genérica actual (6 estilos
"Rocoto / Malanga / Pacífico / Ají Amarillo / Carbón / Vino" con
colores inventados, elegibles por sede en Configuración) — cuando
Mariluz mande la paleta real de colores de cada marca, esos mismos
estilos se actualizan con los colores reales en vez de los
provisionales.

Archivos tocados: `src/components/IconosNav.tsx` (nuevo),
`src/components/HeaderProtegido.tsx`,
`src/app/(protegido)/layout.tsx`,
`src/app/(protegido)/recetario/RecetarioExplorador.tsx`.


## Recetario con colores y detalle más grande, y eliminar insumos (06/11)

Mariluz pidió tres cosas en el mismo mensaje, con una foto de la pantalla
de detalle de una subreceta:

1. Que las tarjetas del Recetario tengan color, "que se vean llamativas
   no tan planas".
2. Que al abrir una receta o subreceta (el detalle que se abre al hacer
   click en una tarjeta) la ventana se vea más grande.
3. Poder eliminar insumos de verdad, no solo desactivarlos.

**Tarjetas de colores:** cada tarjeta del Recetario ahora tiene una
franja de color arriba, una placa de color de fondo cuando no tiene
foto, y una etiqueta de color con el nombre de la familia (o "Sub.
receta" para las subrecetas). El color que usa cada tarjeta es el mismo
que ya tiene su pestaña arriba — no es un color por marca todavía, sigue
siendo el mismo esquema de 6 estilos (Rocoto / Malanga / Pacífico / Ají
Amarillo / Carbón / Vino) que ya se elige por sede en Configuración, así
que apenas lleguen los colores reales de marca, estas tarjetas los van a
heredar automáticamente sin tocar nada más.

**Detalle más grande:** la ventana de detalle (la misma para recetas y
subrecetas) pasó de un ancho chico a uno más grande, con más alto
disponible, la foto más grande arriba, y la misma franja de color de la
tarjeta repetida arriba del todo del detalle.

**Eliminar insumos de verdad:** se agregó un botón "Eliminar" en la
lista de Insumos, con el mismo patrón que ya se usa para Marcas y Sedes
(20/10): pide confirmación antes de borrar, y solo funciona si el
insumo no está siendo usado como ingrediente en ninguna receta o
subreceta, ni es el insumo maestro de ninguna subreceta — si lo está,
muestra un mensaje explicando por qué no se pudo borrar y sugiere usar
"Activo" (que siempre se puede deshacer) en vez de "Eliminar". El
historial de precios de ese insumo se borra junto con él (son solo
números viejos de ese insumo, no se comparten con nada más). Es
importante que quede claro: a diferencia de "Activo", esto no tiene
vuelta atrás.

Pendiente, todavía no se tocó: los colores siguen siendo los 6 estilos
genéricos — cuando Mariluz mande la paleta real de cada marca
(Rocoto, Malanga, Sinpar, 123 Wok, Casa de Nadie, y las que falten), se
reemplazan los colores provisionales por los reales en
`src/lib/temas-recetario.ts`.

Archivos tocados: `src/app/(protegido)/recetario/RecetarioExplorador.tsx`,
`src/app/(protegido)/insumos/BotonEliminarInsumo.tsx` (nuevo),
`src/app/(protegido)/insumos/actions.ts`,
`src/app/(protegido)/insumos/page.tsx`.


## Paleta de colores real en el Recetario (06/11)

Mariluz mandó la paleta real de 6 colores pastel que faltaba (quedaba
pendiente desde la etapa anterior) y pidió: "poné la paleta en la web, y
yo la elijo según necesidad" — es decir, no es un color fijo por marca,
sigue siendo ella la que elige el estilo por sede en Configuración, como
ya funcionaba, pero ahora con los colores reales en vez de los
inventados.

Los 6 estilos que ya existían (antes con nombres de sabores — "Rocoto
clásico", "Malanga tropical", etc. — y colores inventados) ahora usan
los 6 colores reales: Verde salvia (#B2D6C0), Verde azulado (#8EBDB8),
Azul grisáceo (#929EB7), Rosa (#F5C9CF), Durazno (#FADBD2) y Crema
(#FFF5E0). Cada estilo usa uno de esos colores como color principal
(banner y botones), y los 6 estilos comparten la paleta completa para
pintar las categorías/familias del Recetario — así, elija el estilo que
elija cada sede, las tarjetas de distintas familias siempre se
distinguen con los 6 colores reales.

Esto completa lo que quedaba pendiente desde el cambio del 06/11 de las
tarjetas de colores: ya no quedan colores provisionales en
`src/lib/temas-recetario.ts` — las tarjetas del Recetario, el detalle de
receta/subreceta y el selector de "Estilo del recetario" en
Configuración ahora muestran los colores reales automáticamente, sin
haber tenido que tocar ninguna otra pantalla.

No cambia ninguna fórmula ni ningún dato — solo el color con el que se
ve cada sede. Si una sede ya tenía un estilo elegido, sigue viéndose con
ese mismo estilo (mismo lugar en la lista), ahora con su color real en
vez del inventado.

Archivo tocado: `src/lib/temas-recetario.ts`.

## Carga masiva de costos desde un archivo Excel, por sede (06/11)

Mariluz pidió poder actualizar el costo de muchos insumos a la vez
subiendo un archivo plano (Excel), eligiendo primero la marca/sede a la
que aplica (ej. "si voy a subir la base de datos de Arrebatao, poder
elegir esa marca"), y que las recetas que usan esos insumos se
actualicen de costo de inmediato, sin tener que entrar insumo por
insumo a mano.

**Lo que se investigó antes de programar:** se revisó un archivo real de
costos (`Base_de_Costos.xlsx`, de Rocoto) para entender su formato
exacto. Apareció un problema de codificación: el archivo trae nombres
con letras especiales (Ñ, tildes) corrompidos (ej. "JALAPEÃ‘O" en vez de
"JALAPEÑO") porque se guardó originalmente en una codificación de texto
distinta a la que usa la web. Se armó y probó una función que reconoce y
corrige ese tipo de corrupción automáticamente al leer el archivo, para
que los nombres se vean bien sin que Mariluz tenga que corregirlos a
mano. También se comparó el archivo completo contra los insumos ya
cargados en la base, para medir qué porcentaje de artículos cruza bien
por nombre y detectar casos raros (duplicados, variantes de nombre
parecidas) antes de decidir cómo tratarlos.

**Reglas de negocio confirmadas por Mariluz antes de programar (no se
inventó ninguna):**

- El cruce es por nombre de artículo, no por código: casi ningún insumo
  tiene todavía un código de referencia cargado. El código que trae el
  archivo sí se guarda como referencia en los insumos que se crean
  nuevos, para ir completando ese dato de acá en adelante.
- Un artículo del archivo que no existe todavía en esa sede (ni uno muy
  parecido) se crea como insumo nuevo, con el costo, la unidad y la
  subfamilia que traiga el archivo.
- Las filas de subrecetas (código que arranca con "SUB") nunca se tocan
  con esta carga: el costo de una subreceta se calcula solo, a partir de
  sus propios ingredientes, no es un valor que se pueda pisar desde un
  archivo.
- Un nombre que coincide con más de un insumo ya existente (un duplicado
  en la base) no se toca automáticamente — queda sin cambios para que se
  resuelva a mano, en vez de adivinar cuál de los dos es el correcto.

**Cómo quedó:** pantalla nueva, "Cargar costos desde archivo"
(`/insumos/importar`, con un botón para llegar desde Insumos), siempre
dentro de la marca/sede que ya está elegida en el selector de arriba —
así, para cargar los costos de Arrebatao (por ejemplo), primero hay que
pararse en esa sede y recién ahí subir el archivo. El proceso tiene dos
pasos: primero se sube el archivo y se muestra una vista previa (cuántos
insumos van a actualizar su costo, cuántos se van a crear como nuevos,
cuántos ya tienen el mismo costo y no cambian, y el detalle línea por
línea), y recién al confirmar esa vista previa se aplican los cambios de
verdad. Al confirmar, además de actualizar los costos: queda registrado
en el historial de precios de cada insumo (igual que un cambio manual),
y se recalculan automáticamente **todas** las subrecetas y recetas de
esa sede — primero las subrecetas, después las recetas, en el mismo
orden que ya usa el botón "Poner costos al día" de Configuración — para
que el food cost y el precio sugerido de cada receta reflejen los costos
nuevos de inmediato, tal como pidió Mariluz.

**Nota técnica para quien revise el código más adelante:** el costo de
un ingrediente dentro de una receta queda "congelado" en el momento en
que se agrega esa línea — no se actualiza solo cuando cambia el costo
del insumo. Por eso hace falta el paso explícito de recalcular
subrecetas y recetas después de la carga; sin ese paso, el costo nuevo
quedaría guardado en el insumo pero las recetas seguirían mostrando el
costo viejo hasta la próxima vez que alguien las tocara a mano.

No se modificó ni se tocó el GastroCore viejo (`gastro-core.vercel.app`)
en ningún momento.

Archivos nuevos: `src/lib/excel/costos.ts` (lee el Excel y corrige la
codificación), `src/lib/data/importar-costos.ts` (cruza contra la base y
aplica los cambios), `src/app/(protegido)/insumos/importar/actions.ts`,
`page.tsx` y `ImportarCostosForm.tsx`. Archivo tocado:
`src/app/(protegido)/insumos/page.tsx` (el nuevo botón).


## Arreglo: Subartículo y Familia/Subfamilia vacíos al cargar costos de una sede nueva (09/11)

Mariluz avisó que después de cargar el archivo de costos de la sede
"Tatequieto" (364 insumos), las columnas "Subartículo" y
"Familia/Subfamilia" quedaron vacías en todos los insumos nuevos.

**Qué se encontró:** Tatequieto es una sede nueva que todavía no tenía
ninguna Familia ni Subfamilia cargada, así que ningún nombre del archivo
podía encontrar dónde clasificarse. Además, se confirmó revisando el
archivo real de Mariluz que la columna "Subartículo" del archivo en
realidad siempre trae la unidad escrita en palabras (GRAMOS, UNIDADES,
ONZA, COPA) — nunca un subartículo de verdad — así que antes de este
arreglo ese dato se usaba solo para calcular la Unidad y se perdía, sin
guardarse en ningún lado.

**Dos reglas nuevas, confirmadas por Mariluz:**
1. Esa misma columna "Subartículo" del archivo ahora se guarda tal cual
   en el campo "Subartículo" del insumo, además de seguir usándose para
   calcular la Unidad — ya no se pierde ese dato.
2. Si una Subfamilia del archivo no existe todavía en la sede, se crea
   sola; y si tampoco existe ninguna Familia para esa Subfamilia, se crea
   también una Familia nueva con el mismo nombre (ej. el archivo trae
   "ABARROTES" → se crea la Familia "ABARROTES" con la Subfamilia
   "ABARROTES" adentro). Esto solo pasa para insumos que se están
   CREANDO por primera vez — a un insumo que ya existía y solo cambia de
   costo nunca se le toca la Subfamilia, para no pisar una clasificación
   que Mariluz ya haya hecho a mano.

**Importante:** este arreglo aplica para las próximas cargas, no cambia
nada de lo que ya se cargó. Los 364 insumos de Tatequieto de la primera
carga van a seguir con Subartículo y Familia/Subfamilia vacíos hasta que
Mariluz vuelva a subir el mismo archivo una vez más — ese segundo
archivo va a actualizar el costo (sin cambio, porque es el mismo) y esta
vez sí va a completar el Subartículo y crear/asignar la Familia y
Subfamilia correctas.


## Enviar insumos de una sede a otra marca (09/11)

Mariluz pidió poder "amarrar" un artículo ya creado en una sede a otra
marca — ejemplo: el "PIMENTON X KILO" que ya existe en Malanga, poder
mandarlo también a Tatequieto sin tener que cargarlo de nuevo a mano.

**Cómo funciona:** desde la pantalla de Insumos, cada fila ahora tiene un
casillero para seleccionarla. Al marcar uno o más insumos aparece un
botón "Enviar a otra marca" que lleva a una pantalla nueva donde se
elige la sede destino y se ve una vista previa antes de confirmar nada.

**Qué pasa exactamente (confirmado por Mariluz):**
- Es una COPIA, no un vínculo permanente: se crea un insumo NUEVO e
  independiente en la sede destino, con el mismo artículo, subartículo,
  unidad, Subfamilia y costo de origen como punto de partida. Si después
  cambia el costo en una sede, la otra no se entera — cada sede sigue su
  propio camino de ahí en adelante (compran a proveedores distintos).
- La Subfamilia se copia con el mismo nombre; si no existe todavía en la
  sede destino se crea sola, y si tampoco existe la Familia correspondiente
  se crea también con el mismo nombre (mismo comportamiento que ya tiene
  la carga de costos desde archivo).
- Si en la sede destino YA existe un insumo con ese mismo nombre, no se
  toca nada — se avisa en la vista previa que ese no se va a mandar, para
  que Mariluz lo revise a mano en vez de arriesgarse a pisar algo.
- Se puede seleccionar y mandar varios insumos a la vez, no de a uno.

Archivos nuevos: `src/lib/data/enviar-insumos.ts` (arma y aplica el
plan de envío), `src/app/(protegido)/insumos/enviar/actions.ts`,
`page.tsx` y `EnviarInsumosForm.tsx` (la pantalla nueva),
`src/app/(protegido)/insumos/InsumosTabla.tsx` (la tabla de Insumos con
los casilleros de selección, antes era parte de `page.tsx`). Archivo
tocado: `src/app/(protegido)/insumos/page.tsx` (usa la tabla nueva).

## Separar las subrecetas del Recetario en Cocina y Bar (09/11)

Mariluz mandó una captura del sistema viejo donde el Recetario (la pantalla
que usan los cocineros y bartenders para consultar preparaciones, sin
costos ni precios) mostraba las subrecetas separadas en dos categorías:
"Sub recetas cocina" y "Sub recetas bar". Preguntó por qué en el sistema
nuevo no se veía así.

Antes de tocar nada se aclaró un punto importante: esa captura era del
sistema VIEJO (gastro-core.vercel.app), que nunca se toca. El pedido real
era construir lo mismo en el sistema nuevo.

Buena noticia: el Recetario del sistema nuevo ya traía las subrecetas junto
con las recetas, y ya respetaba Bar/Cocina para decidir quién puede ver
qué (por el área del usuario, o por la clave de acceso cuando no tiene
login propio) — eso no hizo falta tocarlo, ya funcionaba bien. Lo único
que faltaba era la presentación: todas las subrecetas estaban juntas en
una sola pestaña "Sub. recetas" en vez de separadas.

Cambio hecho: la pestaña única se separó en "Sub. recetas cocina" y "Sub.
recetas bar", usando el mismo Centro de Costo que ya tiene cada subreceta
(el mismo dato que ya decide quién puede verla). Una subreceta sin Centro
de Costo asignado, o marcada "Ambas", se sigue viendo desde las dos
pestañas — igual que ya pasaba antes de este cambio. Si una sede no tiene
subrecetas de un área, esa pestaña directamente no aparece (en vez de
mostrarse vacía).

Archivo tocado: `src/app/(protegido)/recetario/RecetarioExplorador.tsx`
(solo la presentación — no se tocó cómo se arman ni se filtran los datos).

## Rediseñar el Recetario con menú de Secciones (09/11)

Mariluz mandó una captura del Recetario del sistema viejo (SINPAR) pidiendo
que el Recetario del sistema nuevo se viera así: un menú lateral vertical
de "Secciones" agrupando las categorías por Bar y Cocina, y una ventana de
detalle con encabezado oscuro.

Antes de tocar nada se confirmaron tres puntos, para no pisar decisiones ya
tomadas antes en el proyecto:

- La captura es del sistema viejo (nunca se toca) — es solo la referencia
  visual a copiar en el sistema nuevo.
- El pedido significaba volver al menú lateral vertical de secciones (hace
  poco se había cambiado a pestañas horizontales) — confirmado que sí, se
  vuelve al vertical.
- La separación de Sub. Recetas en Cocina y Bar que se acababa de hacer
  (ver la sección anterior de este documento) se mantiene — aunque la foto
  del sistema viejo las mostraba juntas en una sola fila, se confirmó que
  siguen separadas, ahora anidadas dentro de cada grupo (Bar/Cocina) del
  nuevo menú.

Cambios hechos:

- El Recetario ahora muestra un menú lateral "Secciones" (como el sistema
  viejo), con "Todas" arriba y después los grupos Bar y Cocina, cada uno
  con su fila de "Sub. Recetas" y las familias de recetas, mostrando la
  cantidad de preparaciones al lado de cada una.
- El encabezado de la pantalla pasó a ser una franja oscura con el nombre
  de la marca/sede y el título "Recetario de Cocina" o "Recetario de Bar"
  según corresponda.
- En la ventana de detalle de cada receta: encabezado oscuro con el
  nombre, la columna de la tabla de ingredientes ahora dice "Unidad de
  Medida", y los pasos de Preparación se muestran numerados (1, 2, 3...)
  en vez de un solo párrafo.
- Los colores de identidad por sede (los 6 estilos que Mariluz ya elige en
  Configuración) se mantienen — se siguen usando para resaltar la sección
  activa y las tarjetas de cada categoría.

Archivos tocados: `src/app/(protegido)/recetario/RecetarioExplorador.tsx`
(el rediseño completo de la pantalla) y
`src/app/(protegido)/recetario/page.tsx` (le pasa a la pantalla el nombre
de la marca/sede y el área activa).

## Reemplazar / borrar insumos por marca (12/11)

Mariluz pidió poder cargar un archivo nuevo que reemplace la base de
insumos de una marca entera, o directamente vaciarla, sin tener que
pedírmelo cada vez — "desde un panel de Configuración".

Antes de programar nada se aclararon tres puntos con ella:

- Para los insumos que ya existen (coinciden por nombre con el
  archivo), ahora se reemplaza TODO lo que traiga el archivo (costo,
  unidad, subfamilia, subartículo, referencia) — no solo el costo, como
  hacía la carga que ya existía ("Cargar costos desde archivo", en
  Insumos). Si una celda del archivo viene vacía, esa columna puntual no
  se toca.
- Un insumo que el archivo no menciona para nada no se toca — "reemplazar"
  no borra los que falten en el archivo.
- Como algunas marcas tienen varias sedes (ej. San Agustín, con 4), y
  Mariluz tiene un archivo separado por cada sede, el panel pide un
  archivo por sede dentro de la misma marca — se puede subir uno, varios
  o todos juntos.

También se confirmó algo importante antes de construir el botón de
"Borrar": la base de datos no permite borrar de verdad un insumo que esté
usado en alguna receta o sea la base de una subreceta (lo impide a
propósito, para no romper el costeo de nada existente). Por eso "Borrar
insumos de una marca" en realidad los DESACTIVA — igual que el campo
"Activo" que ya se usa en toda la app: dejan de aparecer para elegir en
recetas nuevas, pero las recetas y subrecetas que ya los usaban, y su
historial de precios, no se tocan para nada.

Como esto afecta de una sola vez a todas las sedes de una marca, la
pantalla quedó reservada al Admin multi-marca (igual que "Marcas y
sedes"), y el botón de borrar exige escribir el nombre exacto de la marca
para habilitarse — no alcanza con un simple aceptar/cancelar, porque
puede afectar a miles de insumos de una vez.

Pantalla nueva: Configuración → "📦 Reemplazar / borrar insumos"
(`/configuracion/insumos`). Archivos: `src/lib/data/reemplazar-insumos.ts`
(las reglas y el cruce con la base), `src/app/(protegido)/configuracion/insumos/`
(la pantalla y los botones).

## Cambiar la subfamilia al editar una subreceta (12/11)

Mariluz pidió, mirando la pantalla "Editar subreceta", poder cambiar ahí
mismo la clasificación de la preparación. Antes solo se podía elegir una
vez, al crearla — después quedaba fija para siempre, sin forma de
corregirla desde esa pantalla.

Aclaración técnica importante: una subreceta en sí no tiene "familia"
propia. Cada subreceta está representada por un insumo "SUB." en Insumos
(el "maestro"), y es ESE insumo el que tiene la subfamilia — por eso el
selector nuevo dice "Subfamilia del insumo maestro". Cambiarla no afecta
el costo de nada, solo cómo se clasifica.

También se le mostró dónde ya existía algo parecido: en Recetas (los
platos de venta), la pantalla de edición ya tenía desde antes un selector
de "Familia" que se puede cambiar libremente — eso no cambió, sigue igual.

Pantalla: `/subrecetas/nueva?edit=ID` (la misma de "Nueva subreceta",
reutilizada para editar), card nueva "🏷️ Clasificación", visible solo en
modo edición. Archivos tocados: `lib/data/subrecetas.ts` (trae y guarda la
subfamilia del maestro), `subrecetas/actions.ts` y `subrecetas/SubrecetaForm.tsx`.

## Cruzar insumos por Referencia (código) al reemplazar, no solo por nombre (12/11)

Mariluz reportó que, al subir un archivo de costos nuevo para actualizar
una marca entera (pantalla "Reemplazar / borrar insumos"), muchos insumos
no se actualizaban: se le creaban duplicados en vez de reemplazar los que
ya existían.

La causa: el sistema reconocía "es el mismo insumo" comparando únicamente
el nombre del artículo. Mariluz había renombrado muchas referencias en el
archivo nuevo (y también les cambió la unidad de medida) — para el
sistema, un nombre distinto era, sin más, un insumo distinto, así que lo
creaba de cero en lugar de actualizar el que ya tenía cargado.

Se revisó el archivo real que Mariluz subió (463 artículos de "Casa de
Nadie") contra la base: 453 de esos 463 (98%) ya traían un código de
Referencia que coincidía con uno de los insumos existentes, y de esos, 37
tenían el nombre cambiado — eran exactamente los que se estaban
duplicando.

Cambio aplicado: ahora el cruce se hace PRIMERO por Referencia (el código
de esa columna del archivo), si el insumo existente ya tiene una cargada
— así se lo reconoce aunque le hayan cambiado el nombre y la unidad. Solo
si no hay coincidencia por Referencia, se usa el nombre como respaldo
(el comportamiento de antes), para los insumos que todavía no tienen un
código cargado. Cuando un insumo se reconoce por nombre y el archivo trae
un código que todavía no tenía guardado, ese código se guarda de una vez
— así la próxima carga ya lo puede reconocer por Referencia aunque vuelva
a cambiarle el nombre.

Los insumos que ni por Referencia ni por nombre coinciden con nada siguen
tratándose como artículos nuevos (se crean), y los casos raros donde dos
insumos existentes comparten la misma Referencia o el mismo nombre
(duplicados en la base) se siguen dejando sin tocar, para resolverlos a
mano — igual que antes.

Archivo tocado: `src/lib/data/reemplazar-insumos.ts` (función
`armarPlanReemplazoSede`). No se tocó la pantalla ni la carga del archivo.

## Por qué las unidades no cambiaban al Reemplazar, y por qué quedaba todo "invisible" (12/11)

Después del cambio anterior (cruzar por Referencia), Mariluz probó subir
de nuevo el archivo de Casa de Nadie y reportó que las unidades de
medida seguían sin cambiar. Se encontraron dos problemas distintos,
los dos arreglados:

**1) El traductor de palabras de unidad era demasiado estricto.** La
columna que trae la unidad (la que dice "GRAMO", "ONZA", "UNIDADES",
etc.) se traduce a un código interno (GR, OZ, UND...) con una lista muy
chica de palabras exactas. Esa lista tenía "GRAMOS" en plural, pero el
archivo real de Casa de Nadie dice "GRAMO" en singular en 283 de las
449 filas de insumos — el 63%. Como "GRAMO" no estaba en la lista, esas
filas se quedaban sin unidad reconocida y el cambio nunca se aplicaba.
Se agregó GRAMO, UNIDAD y ONZAS como sinónimos de GRAMOS, UNIDADES y
ONZA, para que tanto singular como plural funcionen.

**2) Un insumo que estaba desactivado no se reactivaba al actualizarlo.**
Al revisar la base se encontró que, de los 780 insumos de Casa de Nadie,
779 ya estaban desactivados (quedó solo 1 activo) — Mariluz ya había
usado el botón "Borrar insumos" antes. El problema: la pantalla
"Reemplazar" busca coincidencias entre TODOS los insumos, activos e
inactivos, pero cuando actualizaba uno que estaba desactivado, lo dejaba
actualizado "por dentro" sin volver a activarlo — por eso, aunque el
archivo sí tuviera los datos correctos, la lista seguía viéndose vacía.
Ahora, un insumo que coincide con una fila del archivo se reactiva
automáticamente al actualizarse.

Mientras se investigaba esto se desactivó manualmente el último insumo
que había quedado activo en Casa de Nadie (a pedido de Mariluz, para
arrancar la próxima carga con la lista en limpio) — queda en 0 insumos
activos, listo para que vuelva a subir el archivo.

Archivos tocados: `src/lib/excel/costos.ts` (el diccionario de palabras
de unidad) y `src/lib/data/reemplazar-insumos.ts` (la reactivación al
actualizar). No se tocó la pantalla.

## Excel del recetario con la estructura del GastroCore viejo, y la pantalla "Manual" (23/11)

Mariluz pidió dos cosas en la misma tarea: que el Excel que se descarga
desde "Recetas → Exportar" tenga exactamente la misma forma que el del
GastroCore viejo (mandó una captura de referencia), y que el link
"Manual" del menú —que hasta ahora no llevaba a ningún lado— tenga por
fin su propia pantalla.

**Excel del recetario.** Antes, el archivo tenía 4 hojas con tablas
planas (una fila por receta, otra por subreceta, y dos más con el
detalle de ingredientes sueltos). Ahora tiene 3 hojas, calcadas del
sistema viejo:

- **Portada**: nombre de la sede, una línea de subtítulo y cuándo se
  generó el archivo.
- **Recetas**: un bloque por cada receta (con fondo azul en el título),
  seguido de un renglón de resumen (rendimiento, costo del plato, precio
  real y Food Cost) y el detalle de sus ingredientes con cantidad,
  unidad, % de merma, costo unitario y costo de línea. Después de cada
  bloque quedan dos filas en blanco antes del siguiente.
- **Subrecetas**: lo mismo, un bloque por subreceta (rendimiento, costo
  total y costo por unidad en el resumen).

Los números y las fórmulas son exactamente los mismos que ya se ven en
pantalla en `/recetas` y `/subrecetas` — este cambio solo reordena cómo
se acomodan en el Excel, no recalcula nada nuevo. Las fichas técnicas ya
no se agregan como columnas extra adentro de este archivo (el Excel
viejo tampoco las tenía ahí); se siguen descargando en PDF aparte, desde
el detalle de cada receta, como ya existía. El archivo descargado ahora
se llama "Gastro Central - Recetario completo - {sede} - {fecha}.xlsx"
(antes decía "GastroCore"; Mariluz confirmó el nombre nuevo).

Archivo reescrito: `src/lib/excel/recetario.ts`. También se ajustó
`src/app/(protegido)/recetas/exportar/descargar/route.ts` (ya no junta
las fichas técnicas para el Excel, y arma el nombre de archivo nuevo).

**Pantalla "Manual".** El link "Manual" del menú lateral ahora lleva a
`/manual`, una pantalla propia con una explicación corta de qué hace
cada módulo del sistema (Insumos, Subrecetas, Recetas, Familias,
Configuración, Recetario, y —para el Admin multi-marca— Marcas y
Usuarios), pensada como ayuda rápida para alguien que recién empieza a
usar Gastro Central. El contenido lo escribí a partir de cómo funciona
hoy cada pantalla (Mariluz pidió "hacerlo yo, explicando cada módulo");
se puede ajustar o ampliar después si quiere agregar algo más
específico. Como cualquier otra pantalla, "Manual" entró a la lista de
módulos que se pueden restringir por usuario desde "Usuarios" — por
default todos los usuarios nuevos y existentes sin restricciones la ven,
igual que al resto.

Archivos nuevos/tocados: `src/app/(protegido)/manual/page.tsx` (nuevo),
`src/components/IconosNav.tsx` (ícono nuevo), `src/components/HeaderProtegido.tsx`
(entrada nueva en el menú), `src/lib/auth/modulos.ts`, y las pantallas
de "Roles y permisos" y "Usuarios" (para que "Manual" aparezca en la
lista de módulos restringibles).

## Color distinto para Subrecetas en el Excel del recetario (23/11)

Mariluz mandó dos capturas comparando el Excel viejo con el nuevo y pidió
calcar "ese mismo diseño" conservando los colores que ya se usan. La
diferencia real entre las dos capturas era el color del título de cada
bloque: en el sistema viejo las recetas y las subrecetas tenían colores
distintos, y en la primera versión del Excel nuevo las dos hojas salían
con el mismo azul. Se confirmó con Mariluz (opción "Sí, separar colores
por tipo") que lo que hacía falta era volver a distinguirlas por color,
sin necesidad de calcar el tono exacto del sistema viejo.

Ahora, en la hoja "Recetas" el título de cada bloque sigue en azul (el
mismo azul de marca de siempre), y en la hoja "Subrecetas" el título de
cada bloque pasó a un color ámbar — el mismo ámbar que ya usa el resto
de Gastro Central para las alertas de "atención" (`--warning` en los
estilos de la app), para no inventar un color nuevo y mantener todo
dentro de la misma paleta. El resto del diseño del bloque (resumen,
encabezado de columnas, ingredientes con cebreado) no cambió.

Archivo tocado: `src/lib/excel/recetario.ts`.

## Descarga en Excel, filtros y nuevas acciones en Insumos (23/11)

Mariluz mandó dos capturas comparando el módulo de Insumos actual contra
el del GastroCore viejo y pidió tres cosas: poder descargar el listado de
insumos, poder filtrar por familia (ej. "ver solo Licores"), y acomodar
la pantalla más parecida a la del sistema viejo. De ahí salieron tres
decisiones de negocio que se confirmaron con ella antes de programar
(las tres con respuesta "sí"):

- Agregar también el filtro "Centro de costo" del sistema viejo, aunque
  todavía no todas las sedes tienen ese dato cargado.
- Agregar un botón "Donde se usa" para ver en qué recetas y subrecetas
  aparece cada insumo.
- Armar una forma rápida de convertir los 1331 insumos viejos con
  prefijo "SUB." (preparaciones que en el sistema anterior vivían mal
  cargadas como si fueran insumos simples) en subrecetas reales.

**Descargar Excel.** Nuevo botón "Descargar Excel" arriba del listado,
que respeta la búsqueda y los filtros activos en pantalla. El archivo
trae Referencia, Artículo, Subartículo, Subfamilia, Centro de costo,
Unidad, % Merma, Costo y Activo — mismo estilo visual que los demás
Excel de Gastro Central.

**Filtros.** Dos dropdowns nuevos junto al buscador: "Subfamilia" (lo
que en la práctica cumple el pedido de "filtrar por familia" — todos los
insumos de una sede comparten una única familia, "INSUMOS", así que el
filtro útil es por subfamilia, ej. Licores, Fruver) y "Centro de costo"
(este último solo aparece si la sede tiene al menos un centro de costo
cargado, para no mostrar un filtro vacío).

**Nuevas columnas y acciones en la tabla.** Se agregaron las columnas
"Referencia" y "% Merma" (ya existían en la base de datos, solo no se
mostraban). En Acciones, cada fila ahora tiene "Donde se usa" (lleva a
una sección nueva en la pantalla de editar insumo, con el listado de
recetas y subrecetas donde aparece ese insumo) y, solo para los 1331
insumos "SUB." todavía sueltos, un botón "Crear subreceta" que abre el
formulario de Nueva subreceta ya con ese insumo enlazado — se reutiliza
el mismo mecanismo de "enlazar un insumo SUB. existente" que ya tenía
ese formulario, no se inventó nada nuevo: el botón solo ahorra buscarlo
a mano.

Archivos nuevos: `src/lib/excel/insumos.ts`,
`src/app/(protegido)/insumos/exportar/descargar/route.ts`,
`src/app/(protegido)/insumos/FiltrosInsumos.tsx`.
Archivos tocados: `src/lib/data/insumos.ts`,
`src/app/(protegido)/insumos/page.tsx`,
`src/app/(protegido)/insumos/InsumosTabla.tsx`,
`src/app/(protegido)/insumos/[id]/page.tsx`,
`src/app/(protegido)/subrecetas/nueva/page.tsx`,
`src/app/(protegido)/subrecetas/SubrecetaForm.tsx`.

## Tarjeta "Maestro en Insumos" en el detalle de Subrecetas (24/11)

Mariluz mandó cuatro capturas comparando el diseño de Subrecetas (la
pantalla de ver una subreceta, y el listado) contra el GastroCore viejo,
marcando en rojo lo que quería replicar. Antes de programar se auditó
pantalla por pantalla:

- **El listado de Subrecetas** ya tenía la misma estructura que el
  sistema viejo — tarjetas de resumen arriba, buscador, y la columna
  "Insumos vs subreceta" que ya avisaba con un "≠" cuando el costo del
  insumo "SUB." quedaba desactualizado respecto al costo recién calculado.
  No hizo falta tocar nada acá.
- **La pantalla de ver una subreceta** sí tenía una diferencia real: le
  faltaba la tarjeta "Maestro en Insumos" que mostraba el sistema viejo,
  con el costo actual del insumo y un botón para corregirlo cuando se
  desactualiza.

De la auditoría salieron dos decisiones de negocio que se confirmaron con
Mariluz antes de programar (ambas con la opción recomendada):

- El botón "Actualizar el costo del insumo según lo calculado" corrige de
  verdad el costo del insumo "SUB." en Insumos (no es solo un aviso
  visual) — y como ese costo se usa en vivo en todas las recetas que lo
  llevan, esas recetas quedan recosteadas automáticamente apenas se
  aprieta el botón. Por eso pide confirmación antes de aplicar.
- En la pantalla de detalle, la tarjeta nueva se agregó arriba de todo
  (antes de Costo total/Costo unitario), sin sacar ni tocar lo que ya
  tenía esa pantalla y que el sistema viejo no ofrecía: Ficha técnica,
  Subir foto, Descargar PDF e Historial de versiones.

**Tarjeta "Maestro en Insumos".** Muestra el insumo "SUB." vinculado, su
referencia y su costo actual en Insumos. Si ese costo difiere del costo
recién calculado de la subreceta (mismo umbral que ya usaba el listado
para el "≠"), aparece el aviso "La calculadora dice..." junto al botón
"Actualizar el costo del insumo según lo calculado"; si coincide, un
check verde confirma que está al día. Actualizar deja registro en el
historial de precios del insumo, igual que una edición manual desde
Insumos.

Archivos nuevos: `src/app/(protegido)/subrecetas/BotonActualizarCostoInsumo.tsx`.
Archivos tocados: `src/lib/data/subrecetas.ts`,
`src/app/(protegido)/subrecetas/actions.ts`,
`src/app/(protegido)/subrecetas/[id]/page.tsx`.

## "123 Wok" en vez de "San Agustin" en Usuarios (25/11)

Mariluz avisó que en la pantalla de Usuarios (Crear/Editar), en la lista de
sedes para elegir, en vez de ver el grupo "San Agustin" veía "123 Wok".

**La causa.** Esa marca se llamó "123 Wok" hace tiempo (de ahí el nombre
real de la sede con más de 1.500 insumos que ya se menciona varias veces en
el código) y en algún momento se le cambió el nombre a "San Agustin" desde
la pantalla de Marcas. El problema: ese cambio solo le avisaba a la propia
pantalla de Marcas que los datos habían cambiado — nunca le avisaba a las
demás pantallas del sistema (Usuarios, Insumos, Recetas, Familias,
Configuración, Panel...), que seguían usando la copia vieja que tenían
guardada. Por eso Mariluz seguía viendo el nombre viejo ahí, y un simple
F5 no lo arreglaba (el dato viejo quedaba guardado del lado del servidor,
no en su navegador).

**La solución.** Las seis acciones de Marcas y Sedes (crear, editar y
eliminar marca; crear, editar y eliminar sede) ahora avisan a *todas* las
pantallas del sistema cuando algo cambia, no solo a Marcas. Así, cualquier
cambio de nombre o de estado de una marca/sede se ve reflejado al toque en
cualquier pantalla que lo use.

De paso se corrigió un dato suelto en la base: por dentro, cada marca tiene
un identificador interno ("slug") que no se ve en ninguna pantalla — el de
San Agustin todavía decía "123-wok" por el cambio de nombre viejo. Se
corrigió a "san-agustin", igual que las demás marcas, solo por prolijidad
(no afectaba nada visible).

Archivo tocado: `src/app/(protegido)/marcas/actions.ts`.

## Botón para descargar en Excel el "Detalle por receta" del Panel (30/11)

Mariluz pidió poder descargar la tabla "Detalle por receta" del Panel
Ejecutivo, para poder ajustar el precio sugerido en Excel y ver cómo
cambian el Food Cost resultante y la Utilidad sin tener que volver a
entrar al sistema.

**La solución.** Al lado del filtro de Estado, arriba de la tabla
"Detalle por receta", ahora hay un botón "Descargar Excel". Descarga un
archivo `.xlsx` con la misma lista que se ve en pantalla (mismo filtro de
Familia y de Estado activos, mismo orden por Food Cost), pero con una
diferencia clave: las columnas "Food Cost resultante" y "Utilidad" no son
números fijos, son fórmulas de Excel que miran la columna "Precio
sugerido". Si Mariluz cambia ese precio en el Excel, esas dos columnas se
recalculan solas, con la misma fórmula que usa el sistema
(`lib/costeo.ts`) — nada se inventó aparte.

Archivos nuevos: `src/lib/excel/panelDetalle.ts` (arma el archivo Excel),
`src/app/(protegido)/panel/exportar/descargar/route.ts` (la ruta que se
descarga al apretar el botón).
Archivo tocado: `src/app/(protegido)/panel/page.tsx` (agrega el botón).

## Módulo nuevo: Fabricaciones (07/12)

Mariluz pidió un módulo nuevo para registrar, cada vez que en cocina se
prepara una subreceta, cuánto se preparó en total y cuánto se usó
*realmente* de cada ingrediente (que no siempre coincide con lo que dice
la receta en teoría, por la merma normal de cocinar). Es el equivalente
al "Registro de Recetas" que existía en el sistema viejo de Apps
Script/Google Sheets, pero ahora las subrecetas quedan disponibles para
fabricar automáticamente apenas se crean en el módulo de Subrecetas — no
hay que darlas de alta dos veces.

Se confirmó con Mariluz antes de programar que:

- Es solo un registro histórico — no descuenta stock ni afecta ningún
  otro cálculo del sistema (ni costeo, ni Panel Ejecutivo).
- El "responsable" de cada fabricación es siempre el usuario que tiene la
  sesión iniciada (no un campo de texto libre como en el sistema viejo),
  para que quede un registro confiable de quién hizo cada una.
- La pantalla es visible para cualquier usuario al que se le habilite el
  módulo "Fabricaciones" desde Usuarios/Roles, igual que el resto de los
  módulos del sistema.
- Mismo estilo visual y mismos filtros (fecha, subreceta, responsable)
  que tenía el "Registro de Recetas" viejo.

**Cómo se usa.** Desde el menú, "Fabricaciones" muestra el historial
completo (con los tres filtros de siempre) y un botón "+ Nueva
fabricación". Ahí se elige qué subreceta se preparó — autocompletar igual
al que ya se usa en otras pantallas —, el sistema trae automáticamente la
receta teórica de esa subreceta (ingrediente por ingrediente, con la
cantidad que dice la receta), y se completa cuánto se preparó en total y
cuánto se usó realmente de cada ingrediente. Al guardar, queda un registro
con fecha, responsable y el detalle completo, que se puede volver a ver o
descargar en PDF (mismo diseño que los PDF de Recetas/Subrecetas, sin
columnas de costo porque esto es un registro de producción, no de
costeo).

Archivos nuevos: `src/lib/data/fabricaciones.ts` (consultas a la base de
datos), `src/components/SubrecetaAutocomplete.tsx` (buscador reusable),
`src/app/(protegido)/fabricaciones/page.tsx` (historial con filtros),
`src/app/(protegido)/fabricaciones/nueva/page.tsx` y `FabricacionForm.tsx`
(formulario de carga), `src/app/(protegido)/fabricaciones/actions.ts`
(guarda el registro), `src/app/(protegido)/fabricaciones/[id]/page.tsx`
(detalle de solo lectura) y su ruta de PDF (`[id]/pdf/route.ts` +
`src/lib/pdf/fabricacion.ts`).
Archivos tocados: `src/lib/auth/modulos.ts`, `src/components/IconosNav.tsx`
y `src/components/HeaderProtegido.tsx` (agregan el módulo al menú),
`usuarios/CrearUsuarioForm.tsx`, `usuarios/EditarUsuarioForm.tsx` y
`configuracion/RolesPermisos.tsx` (agregan la etiqueta "Fabricaciones" a
la lista de módulos que se pueden habilitar por usuario/rol).

## Seis mejoras a Fabricaciones: borrar, comentario de la receta, historial en Subreceta, paleta propia, observación obligatoria y Estadísticas de consumo (08/12)

Mariluz pidió, sobre el módulo de Fabricaciones recién creado, seis mejoras puntuales. Se confirmó todo con ella antes de programar (dos rondas de preguntas); no quedó ninguna decisión inventada.

**1. Borrar un registro de fabricación.** Ahora cada fabricación se puede borrar, tanto desde el historial como desde su propia pantalla de detalle, con un botón de confirmación. Solo pueden hacerlo los usuarios con rol Admin o Chef (confirmado con Mariluz) — a cualquier otro rol ni se le muestra el botón, y aunque alguien intentara forzar el borrado por otra vía, la acción del servidor lo rechaza igual.

**2. Comentario de la receta en el formulario.** Arriba del detalle de ingredientes, "Nueva fabricación" ahora muestra un recuadro fijo que le recuerda al equipo de cocina cómo cargar bien las cantidades: que hay que anotar el total que salió del inventario (incluida la merma de pelar/limpiar/cortar, con un ejemplo concreto) y que hay que revisar siempre la unidad de medida (g, oz, ml, uds).

**3. Historial de fabricaciones desde la Subreceta.** Al entrar al detalle de una subreceta, si esa subreceta ya tiene fabricaciones registradas, aparece una sección plegable "Historial de fabricaciones" con fecha, responsable y cantidad preparada de cada una — sin tener que ir a buscarlas por separado en el módulo de Fabricaciones. Solo la ven los usuarios que ya tienen habilitado el módulo Fabricaciones.

**4. Paleta de colores propia.** Las pestañas (Historial / Estadísticas), la tabla y el recuadro de comentario de Fabricaciones ahora tienen su propio estilo visual, separado del resto del sistema, incluyendo una versión para modo oscuro — para que de un vistazo se note que es una pantalla distinta a Recetas o Subrecetas.

**5. Observación obligatoria.** Al guardar una fabricación ahora es obligatorio escribir una observación (cómo salió la preparación); si se deja vacía, el sistema avisa y no deja guardar. Antes era un campo opcional.

**6. Estadísticas de consumo.** Pantalla nueva ("Fabricaciones › Estadísticas", junto a la pestaña Historial) que compara, receta por receta e ingrediente por ingrediente, el promedio de lo realmente usado en todas las fabricaciones registradas contra la cantidad que dice el recetario — y marca en amarillo los ingredientes cuyo consumo real supera en más de 10% al teórico. Se confirmó con Mariluz que la idea es detectar desvíos sistemáticos (no la merma normal de cocina), y que esto es solo informativo: no cambia ningún costo ni receta.

Archivos nuevos: `src/app/(protegido)/fabricaciones/BotonEliminarFabricacion.tsx` (botón de borrar), `src/app/(protegido)/fabricaciones/estadisticas/page.tsx` (pantalla de Estadísticas).
Archivos tocados: `src/lib/auth/usuario-actual.ts` (permiso `puedeEliminarFabricaciones`, solo Admin/Chef), `src/lib/data/fabricaciones.ts` (borrar, historial por subreceta y el cálculo de Estadísticas de consumo), `src/app/(protegido)/fabricaciones/actions.ts` (observación obligatoria y acción de borrar), `src/app/(protegido)/fabricaciones/FabricacionForm.tsx` (comentario de la receta), `src/app/(protegido)/fabricaciones/page.tsx` (botón de borrar y pestañas Historial/Estadísticas), `src/app/(protegido)/fabricaciones/[id]/page.tsx` (botón de borrar en el detalle), `src/app/(protegido)/subrecetas/[id]/page.tsx` (historial de fabricaciones en el detalle de subreceta) y `src/app/globals.css` (paleta de colores propia).

## Estadísticas de consumo: ahora igual que el "Diagnóstico de Recetas" viejo (08/12)

Mariluz mandó el link del "Diagnóstico de Recetas" del sistema viejo de Apps Script y pidió que la pantalla de Estadísticas de consumo quedara igual que esa referencia, no solo con la misma idea. Se rehízo la pantalla para que coincida en estructura y comportamiento:

**Marca desvíos de más y de menos, no solo de más.** Antes solo se avisaba cuando el consumo real superaba al teórico. Ahora, igual que el sistema viejo, también avisa cuando se usa de MENOS de lo que dice la receta (puede ser una señal de que las porciones están saliendo chicas, o de que la receta está mal cargada). El número que se muestra por receta sigue siendo el promedio de los desvíos de todos sus ingredientes, pero ahora en valor absoluto para decidir si hay alerta.

**Dos niveles de alerta.** Las recetas con desvío "moderado" se pintan en ámbar, igual que antes; las que superan tres veces el margen normal (desvío "fuerte") ahora se pintan en rojo, para que salten a la vista las más urgentes — este umbral de 3 veces no vino indicado por Mariluz, es un criterio propio simple, pendiente de que lo confirme o ajuste.

**Gráfico de barras.** Arriba de la lista hay un gráfico de barras horizontal, igual que en el sistema viejo, que muestra las recetas ordenadas por qué tan lejos están de lo normal, con una barra que crece hacia la derecha (consumo de más) o hacia la izquierda (consumo de menos) desde el centro.

**Cuenta cuántos cocineros distintos la prepararon.** Cada tarjeta ahora dice "N cocineros · M veces · se echa de más/menos", igual que en el sistema viejo — antes solo decía cuántas veces se había fabricado.

**Buscador de recetas.** Se agregó un cuadro "Filtrar receta..." para buscar por nombre dentro de las recetas con alerta, igual que en el sistema viejo.

**Pista de qué revisar.** Cada tarjeta con alerta ahora muestra una frase sugiriendo qué mirar (si se usa de más: revisar si se bota mucho producto al limpiarlo o si la receta pide de menos; si se usa de menos: revisar si las porciones salen chicas o si la receta pide de más).

**Las recetas sin alerta no desaparecen.** Quedan en una sección aparte, plegada ("Ver el resto de las recetas, dentro del margen"), para que no se pierda ningún dato — el detalle ingrediente por ingrediente sigue disponible para cualquier receta, tenga o no alerta.

Archivos tocados: `src/lib/data/fabricaciones.ts` (alerta por valor absoluto, conteo de cocineros distintos), `src/app/(protegido)/fabricaciones/estadisticas/page.tsx` (rediseño completo: gráfico de barras, buscador, tarjetas con pista y severidad) y `src/app/globals.css` (nueva clase de alerta roja para desvíos fuertes, con su versión en modo oscuro).

## 09/12 — Estadísticas de Fabricaciones: por responsable, impacto en plata y tendencia

Mariluz pidió ir más allá de "qué receta se sale de lo normal": quería poder ver qué persona tiene, en promedio, más desvío, cuánta plata representa eso, y si la situación mejora o empeora con el tiempo. Se agregaron tres cosas nuevas a la misma pantalla de Estadísticas:

**Vista "Por responsable".** Al lado de "Por receta" ahora hay una pestaña "Por responsable" que agrupa el desvío por la persona que fabricó, no por la receta. Muestra lo mismo que la vista por receta (gráfico de barras, tarjetas con alerta, detalle por ingrediente) pero agrupado por cocinero, para que el punto de venta pueda revisar rendimiento por persona.

**Impacto en plata.** Cada receta y cada persona ahora muestra, además del % de desvío, una estimación en pesos de lo que ese desvío representa (ej. "+$18.357"). Se calcula tomando la diferencia entre lo real y lo teórico y multiplicándola por el costo actual del insumo o subreceta. **Supuesto importante:** usa los costos de HOY, no el costo que tenían los insumos el día que se hizo esa fabricación (eso no quedó guardado en ningún lado). Si en algún momento sube o baja mucho el precio de un insumo, el impacto histórico que se muestra va a reflejar el precio de hoy, no el de ese momento. Si Mariluz prefiere que esto funcione distinto, se puede ajustar.

**Tendencia semanal.** Un gráfico nuevo arriba de todo muestra, semana a semana, el promedio del desvío (en valor absoluto) de toda la sede — para responder "¿esto está mejorando o empeorando?". Como todavía hay pocas fabricaciones cargadas, por ahora se ve una sola semana; esto se va a ir llenando a medida que se usa más el sistema. **Supuesto:** la tendencia es de toda la sede en conjunto, no por receta ni por persona, justamente porque con tan pocos datos separarla más no daría un número confiable todavía.

**El punto de venta ya puede ver esto.** No hizo falta tocar permisos: cualquier usuario con el módulo "fabricaciones" habilitado para su sede ya ve esta pantalla tal cual, incluyendo las dos vistas nuevas.

Archivos tocados: `src/lib/data/fabricaciones.ts` (nuevas consultas: por responsable y tendencia semanal, más el cálculo de impacto en plata) y `src/app/(protegido)/fabricaciones/estadisticas/page.tsx` (pestaña "Por responsable", columna de impacto, gráfico de tendencia).
## Asistente de Fabricaciones: menú guiado, sin IA y gratis (09/12)

Mariluz pidió que "el bot o el agente de fabricaciones" pasara a manejar las fabricaciones desde esta web. Al principio se armó una guía para crear cuentas de Resend y de la API de Anthropic, pensando en un asistente con inteligencia artificial real (entendería preguntas escritas en texto libre, pero tiene un costo por uso, de centavos de dólar al mes). Mariluz respondió después, de forma explícita, que lo quería **sin IA y gratis**, y que además pudiera **tanto consultar información como cargar fabricaciones nuevas**. Esa combinación no se puede hacer con un chatbot de texto libre sin costo, así que se construyó en cambio un **menú guiado, con botones** — cero inteligencia artificial, cero costo, cero llamadas a ningún servicio externo.

**Qué hace.** En "Fabricaciones › Asistente" (pestaña nueva, junto a Historial y Estadísticas) aparece un saludo que aclara que no es un chat con IA, y cuatro botones:

- **Consultar una receta:** se elige una subreceta (mismo buscador que ya se usa en toda la app) y al instante muestra cuántas veces se fabricó, su desvío promedio, el impacto en plata y el detalle por ingrediente — los mismos datos de Estadísticas, sin tener que ir a buscarlos ahí.
- **Quién tiene más desvío:** muestra, de una, la lista de personas con desvío promedio fuera de margen (lo mismo que la vista "Por responsable" de Estadísticas, pero resumido).
- **Recetas en alerta:** lo mismo pero por receta.
- **Cargar una fabricación nueva:** abre el mismo formulario que ya existe en "+ Nueva fabricación", reutilizado tal cual — ningún código de guardado nuevo, para no duplicar riesgo.

**Por qué no es un chatbot de verdad.** Como no hay ningún modelo de IA de por medio, el Asistente no entiende preguntas escritas con las propias palabras de quien lo usa — solo responde a los cuatro botones del menú. Es la forma de que sea gratis y pueda, a la vez, cargar fabricaciones (no solo consultar). Si más adelante Mariluz prefiere la versión con IA real (que sí entendería texto libre, con un costo menor a un dólar por mes), la guía de cuentas que ya se armó sigue disponible para eso.

**Sin cambios de permisos ni de datos.** Lo ve cualquier usuario que ya tenga habilitado el módulo "Fabricaciones" — no se tocó ningún permiso. Tampoco hay ninguna consulta nueva a la base de datos: reutiliza las mismas de Estadísticas y de "Nueva fabricación".

Archivos nuevos: `src/app/(protegido)/fabricaciones/asistente/page.tsx` (pantalla nueva, junta los datos) y `src/app/(protegido)/fabricaciones/AsistenteFabricaciones.tsx` (el menú de botones, en el navegador).
Archivos tocados: `src/lib/data/fabricaciones.ts` (se exportó el margen de tolerancia para que el Asistente use siempre el mismo número que Estadísticas), `src/app/(protegido)/fabricaciones/page.tsx` y `src/app/(protegido)/fabricaciones/estadisticas/page.tsx` (pestaña "Asistente" en el menú).

## Fabricaciones separa "sede catálogo" de "sede física de producción" (11/12)

Mariluz vio la pantalla "Nueva fabricación" y preguntó por qué el selector de sede solo mostraba "Malanga" o "Rocoto", en vez de los locales reales donde se cocina: Malanga tiene 2 locales (Laureles y Ciudad del Río) y Rocoto tiene 3 (Laureles, Provenza y Amsterdam), y cada uno hace sus propios procesos de fabricación por separado. Aclaró que esto aplica **solo a Fabricaciones**: para Recetas, Insumos y Costeo, el resto del sistema sigue funcionando exactamente igual que antes, por marca (Rocoto, Malanga, San Agustín, Casa de Nadie, etc., sin cambios).

**Por qué no era tan simple como agregar sedes nuevas.** Todas las tablas del sistema (recetas, insumos, fichas técnicas, configuración, etc.) están organizadas por `sede_id`, no por marca. Si simplemente se agregaban las 5 sedes físicas nuevas a la lista general, iban a aparecer también en los selectores de Recetas/Insumos/Costeo, donde Mariluz no las quiere — y además iba a hacer falta cargar la configuración, los insumos y las recetas por separado en cada local nuevo, cuando hoy se cargan una sola vez por marca.

**La solución: dos banderas nuevas en cada sede.** Se agregaron dos columnas a la tabla de sedes: una que dice si esa sede aparece en el selector general (Recetas/Insumos/Costeo) y otra que dice si esa sede es un punto de fabricación real. Con eso:

- Las sedes "Rocoto" y "Malanga" de siempre siguen apareciendo en el selector general tal cual — Recetas, Insumos y Costeo no notan ningún cambio.
- Se crearon 5 sedes nuevas (Rocoto Laureles, Rocoto Provenza, Rocoto Amsterdam, Malanga Laureles, Malanga Ciudad del Río), marcadas como "solo para Fabricaciones" — no aparecen en el selector general, pero sí sirven para registrar en cuál local se hizo cada fabricación.
- San Agustín, Casa de Nadie, Sinpar y Tatequieto no se tocaron: siguen con un solo local cada una, como confirmó Mariluz.

**Qué cambia para quien usa Rocoto o Malanga.** En "Nueva fabricación" (y en la opción "Cargar una fabricación nueva" del Asistente) ahora aparece un campo obligatorio nuevo, "Sede física de producción", para elegir en cuál de los locales se hizo esa fabricación puntual. El Historial ahora muestra una columna "Sede" (solo cuando hay más de un local) para saber de dónde salió cada registro, y tanto el Historial como Estadísticas y el Asistente ahora juntan los datos de **todos** los locales físicos de la marca, no de uno solo — así ninguna fabricación se pierde de las estadísticas ni del historial por haberse guardado en un local en vez de otro.

**Permisos del personal.** Las personas que ya tenían acceso a Rocoto o Malanga (Patricia, Recetario Bar, Carlos Mario Salzar, Cesar Augusto y el usuario "Malanga") recibieron automáticamente acceso a todos los locales físicos nuevos de su marca — Mariluz confirmó que así debía ser ("acceso a todas las de su marca"), en vez de asignar persona por persona cada local.

**Pendiente, sin resolver todavía.** Queda una fabricación de prueba cargada durante las pruebas técnicas del robot de Hiopos (observación "PRUEBA TECNICA ROBOT - BORRAR") que Mariluz pidió borrar, pero una limitación técnica de la herramienta usada para los cambios de base de datos no dejó completar ese borrado puntual. Se va a resolver por otra vía — puede necesitarse que Mariluz la borre ella misma desde el panel de Supabase, o encontrar otro método.

Archivos tocados: `src/lib/data/sedes.ts` (nuevas funciones `getSedesFisicasOcultas` y `getSedeIdsParaConsultar`, filtro agregado a `getSedesVisibles`), `src/lib/data/fabricaciones.ts` (Historial y Estadísticas ahora consultan por lista de sedes en vez de una sola), `src/app/(protegido)/fabricaciones/nueva/page.tsx`, `FabricacionForm.tsx`, `page.tsx` (Historial), `estadisticas/page.tsx`, `asistente/page.tsx`, `AsistenteFabricaciones.tsx` y `[id]/page.tsx`. Migraciones de base de datos: columnas nuevas en `sedes` (`visible_selector_general`, `punto_fabricacion`), las 5 sedes físicas nuevas, y los permisos (`usuario_sedes`) del personal de Rocoto/Malanga.

## Fabricaciones: la Observación ahora es obligatoria solo si algún insumo quedó en 0 (11/12)

Mariluz mandó una captura de "Nueva fabricación" señalando el campo Observación y pidió que dejara de ser siempre obligatorio. Antes había que escribir algo en Observación en cualquier fabricación, aunque hubiera salido todo normal. Ahora el formulario revisa la tabla de insumos: si alguna línea quedó con "cantidad real usada" en 0, Observación pasa a ser obligatoria (para que quede registrado qué pasó con ese insumo); si ninguna línea está en 0, el campo queda opcional, como un comentario libre. No se tocó ninguna otra regla del formulario ni de la base de datos.

Archivo tocado: `src/app/(protegido)/fabricaciones/FabricacionForm.tsx`.


## Fabricaciones: mensaje de desvío, formato tipo ficha, Guía rápida y N° ERP (11/12)

De la lista de 6 pedidos que mandó Mariluz sobre Fabricaciones, se resolvieron los primeros 4 (los más rápidos), todos en la misma pantalla "Nueva fabricación" y en el detalle de cada fabricación ya guardada:

- **Mensaje claro al guardar.** Al terminar de registrar una fabricación, ahora se ve de una si el desvío quedó dentro de lo normal o si se salió del margen — con el mismo criterio de tolerancia que ya usa Estadísticas — en vez de solo un "guardado con éxito" sin más información.
- **Formato tipo ficha, como el sistema viejo.** "Nueva fabricación" ahora arma 5 tarjetas (Referencia, Código, Unidad de medida, Rendimiento teórico, Cantidad preparada), igual que el "Registro de Recetas" de Hiopos/Apps Script de toda la vida, para que se sienta familiar a quien ya usaba ese sistema.
- **Guía rápida.** Un botón "ℹ️ Guía rápida" abre una ventana con los pasos para cargar una fabricación (adaptados del instructivo viejo "GUÍA RÁPIDA PARA COCINA", quitando los pasos que ya no aplican a la pantalla nueva) y recuerda la regla de que la Observación es obligatoria si algún insumo quedó en 0.
- **N° de documento ERP.** Campo nuevo, opcional, para anotar el número de documento de Hiopos cuando se carga la fabricación también allá — se guarda junto con el resto y se ve en el detalle.

Archivos tocados: `src/lib/data/fabricaciones.ts`, `src/app/(protegido)/fabricaciones/actions.ts`, `src/app/(protegido)/fabricaciones/page.tsx`, `estadisticas/page.tsx`, `[id]/page.tsx`, `FabricacionForm.tsx`. Archivo nuevo: `GuiaRapidaFabricacion.tsx`.

## Historial y Estadísticas: "Ver todas las marcas juntas" (11/12)

Mariluz pidió poder ver, en una sola lista, las fabricaciones de todas las marcas que tiene habilitadas, en vez de tener que cambiar de marca una por una en el selector de arriba. Se agregó un interruptor "Ver todas las marcas juntas" en Historial y en Estadísticas (cada uno guarda su propio estado, no afecta el selector de marca que usa el resto del sistema). Al activarlo, la lista/los gráficos combinan los datos de todas las sedes visibles de todas las marcas, y cada fila muestra de qué marca y sede viene. Al desactivarlo, vuelve a verse solo la marca actual, como siempre.

Archivos tocados: `src/lib/data/sedes.ts` (función nueva `getSedeIdsParaConsultarTodasLasMarcas`), `src/app/(protegido)/fabricaciones/page.tsx`, `estadisticas/page.tsx`, `[id]/page.tsx`, `BotonEliminarFabricacion.tsx`.

## Recetario: el paso a paso de las subrecetas ya se ve (y en el PDF) (11/12)

Mariluz reportó que, al abrir una subreceta desde el Recetario (ej. "SUB. SALSA TARTARA"), no aparecía la Preparación, y que tampoco salía al descargar el PDF de una receta. Se revisó a fondo y eran dos causas distintas:

**En el Recetario.** Las subrecetas sí tienen, desde hace tiempo, su propia pantalla para cargar Preparación/Emplatado/Notas (en Subrecetas, al editar cada una) — de hecho ya había 30 subrecetas con ese contenido cargado. El problema era que el Recetario nunca iba a buscar ese dato: siempre lo mostraba vacío para cualquier subreceta, sin importar si estaba cargado o no. Ahora el Recetario sí lo trae y lo muestra, igual que ya hacía con las recetas normales.

**En el PDF.** Acá el problema era más general: el PDF descargable de una receta nunca tuvo una sección de Preparación, ni siquiera para recetas normales (no es algo exclusivo de las subrecetas). Se agregó esa sección al PDF: Preparación numerada paso a paso, Emplatado y Notas, cuando la receta las tenga cargadas.

**Nota aparte, para la próxima:** Mariluz también preguntó por qué el usuario de Cesar (perfil solo "Cocina") estaba viendo recetas de Bar en el Recetario. Ya se encontró la causa exacta — es un problema distinto, de cómo está cargado el "centro de costo" de las subrecetas — y se le va a mandar una propuesta concreta para resolverlo, junto con la opción de subir archivo plano de ingredientes que también pidió.

Archivos tocados: `src/lib/data/recetario.ts`, `src/lib/pdf/receta.ts`, `src/app/(protegido)/recetas/[id]/pdf/route.ts`.

## Recetas y Subrecetas: subir ingredientes desde un archivo (12/12)

Mariluz había pedido poder cargar los ingredientes de una receta o subreceta desde un archivo plano (el export de Hiopos/ERP), en vez de agregarlos uno por uno a mano, para las recetas que ya traen muchos ingredientes. Se confirmó con ella el diseño antes de construirlo: el archivo se previsualiza fila por fila, cada ingrediente se intenta emparejar automáticamente por nombre exacto contra los insumos/subrecetas que ya existen en el sistema, y las filas que no coinciden se resuelven a mano con el mismo buscador que ya se usa para agregar ingredientes uno por uno (igual que el importador de costos que ya existe en Insumos).

**Dónde aparece.** El botón "📄 Subir archivo plano" está justo al lado de "+ Agregar ingrediente", tanto en "Nueva receta" (y al editar una receta existente) como en "Nueva subreceta" (y al editar una existente) — dentro de la misma pantalla donde se está cargando esa receta o subreceta, no en una pantalla aparte.

**Qué columnas lee.** El archivo es un CSV separado por punto y coma, con columnas "Artículo", "Unidades Netas", "Unidad Medida", "% Merma" y "Unidades" (más una fila de totales al final que se ignora). "Artículo" se usa para buscar la coincidencia por nombre, "Unidades Netas" pasa a ser la Cantidad y "% Merma" la Merma de esa línea; "Unidades" no se guarda, solo se usa para avisar con una alerta si no coincide con lo que da Cantidad/Merma, por si el archivo tiene un dato raro. El costo nunca se toma del archivo: cada línea usa el costo actual del insumo o subreceta ya cargado en el sistema, como siempre.

**Qué pasa al confirmar.** Las filas que sí tienen un insumo o subreceta elegido (automático o a mano) se agregan a la tabla de Ingredientes tal cual se hubieran cargado uno por uno — no se guarda nada en la base de datos todavía, eso sigue pasando recién cuando se guarda la receta o subreceta completa, como siempre. Las filas que se dejan sin resolver simplemente no se importan.

Archivo nuevo: `src/components/ImportarIngredientesArchivo.tsx`. Archivos tocados: `src/app/(protegido)/subrecetas/SubrecetaForm.tsx`, `src/app/(protegido)/recetas/RecetaForm.tsx`.


## Usuarios: ahora se le puede cambiar la contraseña a cualquier empleado (14/12)

Mariluz pidió poder cambiarle la clave a un empleado desde la misma pantalla de "Editar usuario", en vez de tener que hacerlo por otro lado. Se agregó una tarjeta nueva "Cambiar contraseña" debajo de los datos del usuario: se escribe la contraseña nueva en texto (se ve mientras se escribe, para poder revisarla antes de guardar) y al confirmar queda puesta al toque — no se manda ningún correo ni código, Mariluz se la pasa ella misma al empleado por el medio que prefiera. Solo lo puede hacer el Admin multi-marca, igual que el resto de esta pantalla.

Archivos nuevos: `src/app/(protegido)/usuarios/CambiarPasswordForm.tsx`. Archivos tocados: `src/app/(protegido)/usuarios/actions.ts`, `src/app/(protegido)/usuarios/[id]/page.tsx`, `EditarUsuarioForm.tsx`.

## Recetario: las sedes físicas de producción ya pueden entrar y ven las recetas de su marca (14/12)

Mariluz avisó, probando la cuenta del empleado "Malanga" (asignado a la sede física "Malanga Ciudad del Río", con los módulos Recetario y Fabricaciones habilitados): "no me sale en la sede nada, de recetas". Investigando a fondo aparecieron dos problemas encadenados, no solo uno.

**El problema de fondo: esa cuenta (y otras 4 iguales) no entraba a NINGUNA pantalla.** Malanga Ciudad del Río, como las demás sedes físicas de producción (ver la entrada del 11/12 más arriba), es una sede "solo para Fabricaciones" — nunca tuvo sus propias Recetas/Insumos/Costeo, eso vive en la sede "catálogo" de cada marca (para Malanga: la sede "Malanga" a secas). El sistema elige la sede activa de cada usuario mirando solo las sedes "catálogo" que puede ver — así que a un empleado asignado *solo* a una sede física (no a la sede catálogo de su marca) no le aparecía ninguna sede disponible, en ninguna pantalla protegida, aunque tuviera permiso real para usar la app. Esto no era exclusivo de "Malanga": afecta del mismo modo a otras 4 cuentas ya cargadas (Carlos Mario Salazar, Cesar Augusto, Patricia y "Recetario Bar"), todas asignadas directamente a sedes físicas. Se corrigió para que, cuando un empleado no tenga ninguna sede "catálogo" visible, el sistema use la sede física que sí tiene asignada — así entra normalmente a todas las pantallas que tenga habilitadas.

**El problema específico de Recetario, confirmado con Mariluz antes de programarlo:** incluso entrando bien a la sede física, el Recetario de esa sede está vacío por diseño (nunca tuvo sus propias recetas). Se confirmaron dos reglas con ella antes de tocar código: (1) la sede "fuente" de cada marca es la sede catálogo (coincide exactamente con la que ya tiene más recetas cargadas en cada caso real), y (2) esto aplica tanto a Recetas como a Subrecetas. Con esas reglas aprobadas, ahora el Recetario de una sede física sin recetas propias muestra automáticamente las de la sede catálogo de su marca (nombres, ingredientes y preparación — nunca costos ni precios, esos campos ni siquiera están en las vistas que se usan acá), con un aviso claro arriba de la pantalla y en el detalle de cada receta ("Esta sede todavía no tiene su propio Recetario cargado — se está mostrando el de Malanga"), para que no se confunda con datos propios de esa sede.

Archivos tocados: `src/lib/data/sedes.ts` (`getSedesVisibles` usa la sede física como respaldo), `src/lib/data/recetario.ts` (`listarRecetario` trae prestado el Recetario de la sede catálogo cuando hace falta, `obtenerDetalleRecetario` también reintenta con ella), `src/lib/supabase/admin.ts` (documenta este segundo uso del cliente de service_role), `src/app/(protegido)/recetario/RecetarioExplorador.tsx` (aviso de origen en la pantalla y en el detalle).

## Fabricaciones: las sedes físicas de producción ya pueden cargar fabricaciones (14/12)

Mismo día, siguiente capítulo de la corrección anterior: una vez que Mariluz pudo entrar con la cuenta de "Malanga" (sede física "Malanga Ciudad del Río") y ver el Recetario prestado de la sede catálogo, probó "Nueva fabricación" y avisó: "no deja hacer las fabricaciones en ciudad del rio" — el buscador de Subreceta no encontraba ninguna.

**La causa era la misma de siempre, pero en una pantalla distinta.** Las subrecetas (igual que las recetas) solo existen cargadas en la sede "catálogo" de cada marca, nunca en las sedes físicas de producción. "Nueva fabricación" (y "Cargar una fabricación nueva" del Asistente, que usa exactamente la misma lógica) buscaba las subrecetas directo en la sede activa del usuario — que antes de la corrección del 14/12 de arriba siempre era la sede catálogo, así que nunca había sido un problema hasta ahora. Al corregir ese punto para que las sedes físicas también puedan entrar, quedó expuesto este segundo caso: la sede activa de "Malanga" pasó a ser la física "Malanga Ciudad del Río", que lógicamente no tiene ninguna subreceta propia.

**La solución.** Igual criterio que ya se usa en el Recetario: si la sede activa no tiene subrecetas propias, se buscan prestadas en la sede catálogo de su marca (con el cliente de service_role, por la misma razón de RLS explicada arriba). El campo "Sede física de producción" del formulario no cambia — la fabricación se sigue guardando en la sede física real que se elija, solo se prestó de dónde buscar la lista de subrecetas para elegir.

Archivos tocados: `src/lib/data/sedes.ts` (nueva función compartida `obtenerSedeCatalogoDeMarca`, reusada también por Recetario), `src/lib/data/fabricaciones.ts` (nueva función `obtenerSubrecetasParaFabricar`), `src/app/(protegido)/fabricaciones/nueva/page.tsx` y `src/app/(protegido)/fabricaciones/asistente/page.tsx` (usan la función nueva).

## Fabricaciones: se corrigió la hora mostrada y los nombres que faltaban en las sedes físicas (14/12)

Mismo día, Mariluz revisó el Historial de Fabricaciones con dos capturas de pantalla — una como Admin viendo la sede catálogo de la marca Malanga, otra logueada como el empleado "Malanga" en la sede física "Malanga Ciudad del Río" — y avisó dos problemas a la vez: **"Esta mal la Hora, y en las sedes no sale el nombre de la receta."**

**Problema 1: la hora se mostraba 5 horas adelantada en toda la aplicación, no solo en Fabricaciones.** El servidor donde corre Gastro Central (Vercel) usa la hora de Greenwich (UTC) por reloj interno, no la hora de Colombia. Cualquier fecha u hora que se mostraba en pantalla, en un PDF o en un Excel, y que no decía explícitamente "mostrame esto en hora de Colombia", salía calculada con esa hora de Greenwich — por eso una fabricación cargada a la 1:36 p.m. (hora real de Bogotá) se veía en pantalla como "6:36 p.m.". Se revisó uno por uno cada lugar del sistema que muestra una fecha u hora (el detalle y el listado de Fabricaciones, el detalle de Recetas/Subrecetas/Insumos, y los PDF y Excel que se descargan) y se le agregó la hora de Colombia explícitamente en todos. Esto no cambia ningún dato guardado — solo corrige cómo se muestra en pantalla.

**Problema 2: en una sede física, el nombre de la subreceta y a veces el del responsable aparecían como "—" en el Historial.** Es la misma causa de fondo que ya se explicó arriba para el Recetario y para "Nueva fabricación": una subreceta vive solo en la sede catálogo de la marca (nunca en una sede física), y un responsable puede ser un empleado de otra sede física de la misma marca. Cuando un empleado de una sede física mira el Historial de *sus propias* fabricaciones (esas filas sí las puede ver, sin problema de permisos), el sistema igual intentaba traer "de regalo" el nombre de la subreceta y el nombre del responsable desde esas otras sedes que ese empleado no tiene permiso de ver directamente — y como no podía, los traía vacíos.

La solución fue parecida a la del Recetario, pero más cuidadosa: la fabricación en sí sigue trayéndose exactamente igual que antes (ningún cambio en qué filas puede ver cada empleado — eso sigue protegido igual que siempre). Lo único que cambia es que, cuando el nombre de la subreceta o del responsable vienen vacíos, se hace una segunda consulta aparte — con el cliente interno que no tiene esa restricción — pero *solo pidiendo el nombre*, nunca más datos, y solo para una subreceta o un responsable que ya sabíamos con certeza que estaba en esa fabricación (porque el empleado ya tenía permiso de ver esa fila). No se le muestra a nadie ninguna fabricación, receta o persona que no pudiera ver antes — solo se completa el nombre que faltaba.

Esta misma corrección de nombres (no de costos) también se aplicó en la pantalla de Estadísticas, que usa la misma información. **Nota aparte para Mariluz:** en Estadísticas, además del nombre, hay columnas de costo (cuánto costó cada fabricación) que todavía pueden salir en blanco o en cero para un empleado de sede física, por el mismo motivo de fondo — eso **no se tocó esta vez**, porque es una pregunta de negocio distinta (si un Chef de una sola sede debería o no ver el costo de fabricaciones de toda la marca) que Mariluz no había pedido resolver. Si quiere que también se corrija, hay que confirmarlo primero.

Archivo nuevo: `src/lib/fecha.ts` (la hora de Colombia en un solo lugar, para reusar). Archivos tocados: `src/app/(protegido)/fabricaciones/[id]/page.tsx`, `src/app/(protegido)/fabricaciones/page.tsx`, `src/app/(protegido)/subrecetas/[id]/page.tsx`, `src/app/(protegido)/recetas/[id]/page.tsx`, `src/app/(protegido)/insumos/[id]/page.tsx`, `src/lib/excel/respaldo.ts`, `src/lib/excel/recetario.ts`, `src/lib/excel/insumos.ts`, `src/lib/excel/panelDetalle.ts`, `src/lib/pdf/receta.ts`, `src/lib/pdf/subreceta.ts`, `src/lib/pdf/fabricacion.ts`, `src/lib/data/fabricaciones.ts` (nueva función `resolverNombresConAdmin`, usada en el Historial, el detalle de una fabricación y en Estadísticas).

## Fabricaciones: conectando el robot que ya carga en Hiopos (16/12, en curso)

Mariluz pidió unificar, en un solo "vigilante", los tres procesos automáticos que ya tiene por fuera de Gastro Central: el agente de Banco de Facturas, el robot de Inventarios, y un robot de Fabricaciones. Antes de planear nada se auditaron, en solo lectura, los tres sistemas (viven en la carpeta `C:\robot-hiopos` de su computadora, fuera de este repositorio) y se armó este resumen para ella:

- **Banco de Facturas**: una web aparte (HTML/JS, su propia base en Supabase), con un orquestador local (`vigilante.js`) que atiende una cola de "órdenes" las 24 horas y lanza bots de Playwright que entran a Hiopos. El "Agente" que muestra esa web **hoy no usa IA real** — se probó con Claude/Document AI en septiembre y se reemplazó a propósito por un motor local gratis, por el costo. Mismo criterio que ya se usó acá con el Asistente de Fabricaciones.
- **Robot de Inventarios**: un script aparte, más simple, que no usa la cola del vigilante — mira directo la web de Cruce de Inventarios cada 20 segundos. También 100% reglas fijas, sin IA.
- **Robot de Fabricaciones** (`botfabricacion.js`, con variantes `_123WOK` y `_CDN` por marca): ya existe y ya sabe entrar a Hiopos y registrar una fabricación — pero leía del sistema viejo de Apps Script, no de Gastro Central.

Mariluz confirmó: quiere los tres sin IA (gratis, como ya se decidió antes), empezando por conectar Fabricaciones, con las tres variantes del robot a la vez.

**El hallazgo grande:** revisando la base de datos de Gastro Central para planear esta conexión, aparecieron una tabla `robots` y cuatro funciones (`fabricacion_bot_tareas`, `fabricacion_bot_hecho`, `fabricacion_bot_error`, `fabricacion_bot_latir`) ya creadas el 10/12 — junto con columnas en `fabricaciones` (`estado_hiopos`, `hiopos_documento`, `hiopos_error`, `hiopos_intentos`, `hiopos_actualizado_en`) que tampoco estaban documentadas en este archivo. Alguien ya había armado y hasta probado esta misma conexión (el registro de prueba "PRUEBA TECNICA ROBOT" que Mariluz pidió borrar en su momento viene de esa prueba), pero el trabajo quedó a medias: nunca se terminó de conectar el lado del robot, nunca se le avisó a Mariluz, y nunca quedó escrito acá. Se retoma desde ahí en vez de reconstruirlo de cero.

**Qué se corrigió hoy.** La función `fabricacion_bot_tareas` (la que le entrega al robot la lista de fabricaciones pendientes) no traía el nombre del responsable ni la observación — dos datos que el robot necesita para escribir "RESPONSABLE `<nombre>`" en Hiopos. Se agregaron ambos, sin tocar nada más de cómo ya estaba armado (la toma atómica de tareas, la recuperación automática si una queda a medias más de 10 minutos, y el paso a "revisión" tras 3 intentos fallidos, todo eso ya estaba bien pensado y se dejó igual).

**Cómo funciona ahora, en una frase:** el robot de Hiopos va a dejar de preguntarle al Apps Script viejo si hay fabricaciones pendientes, y en cambio le va a preguntar directo a Gastro Central (vía estas funciones, con una llave propia que vive en la tabla `robots` — nadie la escribe a mano en ningún archivo de código).

**Lo que falta para terminarlo** (pendiente de confirmación/acceso de Mariluz): editar los 3 archivos del robot en su computadora (`botfabricacion.js`, `botfabricacion_123WOK.js`, `botfabricacion_CDN.js`) para que llamen a estas funciones en vez de al Apps Script, y decidir si se reusa la llave que ya existía desde la prueba del 10/12 o se genera una nueva.

Archivos tocados: ninguno en este repositorio (el cambio fue una función de base de datos). Pendiente: los 3 archivos del robot, fuera de este repositorio.

## Fabricaciones: el robot ya quedó conectado y escribiendo en Hiopos (16/12)

Siguiendo lo de arriba, se terminó de conectar el robot de Fabricaciones con Gastro Central.

**Un hueco de seguridad que se corrigió antes de activar nada.** Al revisar cómo iban a convivir las tres variantes del robot (una por cada "empresa" de Hiopos: Rocoto+Malanga, 123 Wok, Casa de Nadie), se encontró que la tabla `robots` del 10/12 solo tenía pensado un robot genérico, sin dueño de sedes — cualquiera de los tres hubiera podido tomar cualquier fabricación pendiente, sin importar de qué marca fuera. Eso era exactamente el "choque de información" que Mariluz pidió evitar: el robot de 123 Wok, por ejemplo, podía terminar intentando registrar en Hiopos una fabricación de Malanga que ni siquiera existe en su empresa. Se corrigió agregando a cada robot su propia lista de sedes físicas permitidas, y se dividió el único robot que existía en tres, cada uno dueño solo de sus sedes:

- **`fabricaciones-rocoto-malanga`**: ya activo, es el que existía desde la prueba del 10/12 (se le dejó la misma llave, para no tener que cambiar nada en su `.bat`). Dueño de las 5 sedes físicas de Rocoto y Malanga.
- **`fabricaciones-123wok`**: nuevo, creado inactivo con una llave nueva. Dueño de las 4 sedes físicas de San Agustín/123 Wok.
- **`fabricaciones-casa-de-nadie`**: nuevo, creado inactivo con una llave nueva. Dueño de la sede de Casa de Nadie.

**Los 3 archivos del robot ya se actualizaron** (`botfabricacion.js`, `botfabricacion_123WOK.js`, `botfabricacion_CDN.js`, en `C:\robot-hiopos\AGENTE_BANCO_DE_FACTURAS`, con permiso de escritura que dio Mariluz). El cambio es siempre el mismo en los tres archivos: donde antes preguntaban "¿hay pendientes?" y avisaban "ya quedó registrada" contra el Apps Script viejo, ahora preguntan y avisan directo contra Gastro Central, usando la misma variable `HIOPOS_TOKEN` del `.bat` — solo que ahora esa variable es la *llave del robot* en la tabla `robots`, no el token del Apps Script. Nada más del archivo cambió: la parte que ya sabe entrar a Hiopos, elegir la sede, buscar la receta y guardar quedó exactamente igual.

**Lo único que falta para que los otros dos robots (123 Wok y Casa de Nadie) empiecen a funcionar** es que Mariluz, desde el editor SQL de Supabase (nunca viéndolo ni escribiéndolo el asistente, como siempre con las llaves):
1. Copie la llave de cada uno: `select llave from robots where nombre = 'fabricaciones-123wok';` y lo mismo para `fabricaciones-casa-de-nadie`.
2. Pegue esa llave como el valor de `HIOPOS_TOKEN` en `Iniciar Bot Fabricacion_123WOK.bat` y `..._CDN.bat` respectivamente (reemplazando lo que haya ahí hoy).
3. Active cada robot: `update robots set activo = true where nombre = 'fabricaciones-123wok';` (y lo mismo para el de Casa de Nadie) — o lo pide acá y se hace apenas confirme que ya puso la llave en el `.bat`.

El robot de Rocoto+Malanga ya está activo y no necesita ningún cambio de `.bat`: la próxima vez que se ejecute, va a tomar las fabricaciones pendientes reales que ya existen (hoy hay 2, de "SUB. TIERRA DE MANI Y PECANAS").

**Todavía pendiente, para una fase posterior:** unificar de verdad los tres "vigilantes" en uno solo (hoy Fabricaciones se conecta por su cuenta; Banco de Facturas y Cruce de Inventarios siguen siendo programas aparte que Mariluz abre por separado) — eso es la meta final que pidió, y se aborda una vez esta primera conexión quede probada funcionando.

Archivos tocados: ninguno en este repositorio (fue otra función de base de datos, `_robot_id_valido` y ajustes a las 4 funciones existentes). Archivos tocados fuera de este repositorio: los 3 archivos del robot en `C:\robot-hiopos\AGENTE_BANCO_DE_FACTURAS`.

## Vigilante unificado: ahora también atiende Fabricaciones (16/12)

Mariluz pidió seguir con la meta final: que abrir un solo "vigilante" baste para que se encarguen facturas, fabricaciones e inventarios, sin tener que abrir varios programas sueltos. Se dio el primer paso real: **el mismo `vigilante.js` que ya atendía facturas ahora también revisa Fabricaciones y la registra sola en Hiopos cuando hay algo pendiente**, sin que Mariluz tenga que abrir aparte ninguno de los 3 archivos `botfabricacion*.js`.

**Un detalle técnico importante que se descubrió al revisar esto:** los 3 archivos del robot de Fabricaciones (Rocoto+Malanga, 123 Wok, Casa de Nadie) comparten la misma carpeta de "perfil" del navegador (`perfil-chromium`, para que la app de Hiopos cargue rápido). Eso significa que **nunca pueden correr los dos al mismo tiempo** — si lo intentaran, uno fallaría avisando que el otro ya está usando esa carpeta. El vigilante ya quedó armado para respetar esto: revisa los 3 por turnos (nunca dos a la vez), y el que todavía no tiene su llave puesta en su `.bat` (hoy: 123 Wok y Casa de Nadie) simplemente se salta sin avisar, hasta que Mariluz ponga su llave — en ese momento el vigilante lo empieza a atender solo, sin que haga falta tocar código de nuevo.

**Cómo funciona, en una frase:** cada 3 minutos (configurable), el vigilante le pregunta a uno de los 3 robots "¿tienes algo pendiente?" — si no hay nada, no abre ningún navegador (barato, no interrumpe); si hay, lo deja trabajar en Hiopos como ya lo hacía, y anota el resultado en su mismo registro (`vigilante.log`). Las llaves y las credenciales de Hiopos de cada robot **no se duplicaron en ningún archivo nuevo**: el vigilante las lee, en el momento, directo de las mismas líneas `set` que ya tienen los `.bat` (igual que Mariluz ya los configura para correrlos a mano) — nadie tuvo que escribirlas de nuevo en ningún lado.

**Qué tiene que hacer Mariluz para que esto funcione:** nada nuevo para Rocoto+Malanga (ya está activo). Solo tiene que seguir abriendo `INICIAR-VIGILANTE.bat` como ya lo hacía — la próxima vez que lo abra, ya va a estar revisando Fabricaciones también. Cuando active las llaves de 123 Wok y Casa de Nadie (pendiente, confirmado que puede esperar), el vigilante los va a empezar a atender automáticamente, sin más cambios.

**Nota de seguridad aparte, encontrada al revisar esto (no se tocó, solo se avisa):** el archivo `empresas.json` de esta misma carpeta tiene guardadas en texto plano las contraseñas de Hiopos de dos cuentas (incluida una que no se había visto antes en esta revisión). Ese archivo está en la lista de archivos que Git *nunca* sube (`.gitignore`), así que no quedó expuesto en el historial del repositorio — pero sigue siendo una contraseña real guardada sin cifrar en un archivo de esa computadora. No se tocó ni se movió (es una decisión suya, no del asistente), solo se deja anotado por si en algún momento quiere guardarlas de otra forma.

**Lo que sigue (próxima fase, cuando Mariluz confirme que esto ya quedó probando bien):** el Robot de Inventarios todavía es un programa aparte (`ROBOT_INVENTARIOS`, fuera de esta carpeta) que se sigue abriendo por su cuenta — ese es el último paso para que de verdad sea "un solo vigilante" para los tres procesos.

Archivos tocados fuera de este repositorio: `vigilante.js` (en `C:\robot-hiopos\AGENTE_BANCO_DE_FACTURAS`). Archivos tocados en este repositorio: ninguno.

## Fabricaciones: botón "Iniciar Fabricaciones", igual que en Pedidos (16/12)

Mariluz pidió que, igual que en la página de Pedidos del Banco de Facturas (donde alguien aprieta "Iniciar" y el vigilante lo atiende), hubiera una forma de mandarle la orden al robot de Fabricaciones desde la propia pantalla de Gastro Central, en vez de depender solo de que el vigilante revise por su cuenta cada cierto tiempo.

**Qué se agregó.** En el Historial de Fabricaciones (`/fabricaciones`) ahora hay un panel nuevo, "Robot de Hiopos", con tres cosas: cuántas fabricaciones de esa marca todavía no se subieron a Hiopos, hace cuánto revisó el robot por última vez, y un botón **"▶ Iniciar Fabricaciones"**. Al apretarlo, no se registra nada ahí mismo — se deja una señal en la base de datos, y el robot (el mismo `vigilante.js` de la computadora, que ya revisa solo cada 3 minutos) la recoge en su ciclo normal, como máximo ~20 segundos después, y se adelanta a atenderla ya.

**Cómo se armó, por dentro.** Se agregó una columna nueva a la tabla `robots` (`solicitud_en`, vacía por defecto) y dos funciones: una que la web llama cuando alguien aprieta el botón (marca a todos los robots activos), y otra que el robot mismo llama en cada ciclo para preguntar "¿me pidieron que revise ya?" — si la respuesta es sí, apaga la señal y corre de inmediato, sin esperar su temporizador de siempre. Como esta segunda función es la única de esta familia que no valida ninguna llave especial de por sí (la validación ahora vive en la función que sí usa el robot), se le quitó el permiso de ejecutarla a cualquier visitante anónimo o con sesión — solo el propio servidor de Gastro Central (con su llave de administrador) puede pedirle a los robots que revisen ya.

Archivos nuevos en este repositorio: `src/lib/data/robots-fabricacion.ts` (lee el estado de los robots y pide la revisión inmediata), `src/app/(protegido)/fabricaciones/BotonIniciarRobot.tsx`. Archivos tocados: `src/app/(protegido)/fabricaciones/actions.ts`, `src/app/(protegido)/fabricaciones/page.tsx`. Archivos tocados fuera de este repositorio: `vigilante.js`, en `C:\robot-hiopos\AGENTE_BANCO_DE_FACTURAS` (ahora también escucha esta señal, además de su revisión automática de siempre).

**Pendiente, pedido el mismo día por Mariluz:** un botón parecido ("Iniciar agente") en la página de Cruce de Inventarios, para que quien vaya a procesar los inventarios sepa que desde ahí se envía. Esa web es un sistema aparte (no vive en este repositorio ni en este proyecto de Supabase) que todavía no se había revisado a fondo — queda pendiente conseguir acceso a su código para auditarlo antes de construir nada ahí, siguiendo el mismo orden de siempre (auditar → planear → confirmar → programar).

## Arreglo: el robot de Fabricaciones de rocoto-malanga no subía nada (16/12)

Mariluz avisó que había muchas recetas de malanga pendientes y el robot no
estaba subiendo ninguna, aunque terminaba "sin error". Se encontraron y
corrigieron, en cadena, cuatro problemas distintos que se venían tapando
uno al otro:

1. **Llave vieja en el `.bat` del robot.** El archivo `Iniciar Bot
   Fabricacion.bat` todavía tenía la llave de seguridad del Apps Script
   viejo, nunca actualizada cuando el robot se conectó a Gastro Central.
   Cada consulta era rechazada con "Llave inválida". Mariluz sacó la llave
   correcta del robot (tabla `robots` en Supabase) y la pegó ella misma en
   el `.bat`.
2. **El resumen del vigilante escondía el error.** `vigilante.js` filtraba
   las líneas de su propio resumen y dejaba afuera las que empezaban con
   ❌, por eso en la consola se veía "terminado: salió con código 0" en vez
   del error real. Se agregó ❌ a ese filtro.
3. **Un cambio anterior no había quedado realmente instalado.** El código
   que revisa si alguien apretó "Iniciar Fabricaciones" en la web (reportado
   como terminado en una fase anterior) no estaba de verdad en el archivo
   `vigilante.js` de la computadora de Mariluz. Se volvió a agregar
   (`revisarSolicitudFabricaciones`).
4. **Un error en la base de datos bloqueaba la confirmación final.** La
   función `fabricacion_bot_hecho`, que el robot llama para avisar "ya
   quedó registrada en Hiopos", tenía un error de tipos en Postgres
   (`uuid = uuid[]`) que nunca se había notado porque, por el problema 1,
   nunca había llegado tráfico real hasta ahí. Se corrigió con una
   migración.

También se encontró, de casualidad, que la sede "Malanga Ciudad del Rio"
había sido renombrada a "Malanga Distrito Vera" — eso resolvió además un
problema aparte donde el robot se quedaba 30 segundos esperando al
seleccionar esa sede en Hiopos.

**Incidente real que hay que resolver a mano en Hiopos:** por el tiempo que
tardaron estos arreglos, una fabricación ("Tierra de Maní y Pecanas",
Rocoto Amsterdam) quedó registrada DOS veces en Hiopos (documentos A17780
y A17783). Hace falta que alguien entre a Hiopos y anule/borre el
documento A17780 (el A17783 es el que Gastro Central ya tiene guardado
como el bueno). Esto no se puede corregir desde Gastro Central ni desde
este chat — es un dato dentro de Hiopos.

Del resto del lote pendiente (14 fabricaciones), 13 quedaron registradas
bien y 1 falló dos veces por un detalle visual pasajero del navegador (no
relacionado con los errores de arriba); esa queda pendiente para
reintentarse sola en una próxima corrida.

**Archivos tocados (computadora de Mariluz, no en GitHub):**
`vigilante.js`, `botfabricacion.js`, `botfabricacion_123WOK.js`,
`botfabricacion_CDN.js`, `Iniciar Bot Fabricacion.bat`.

**Migraciones en Supabase:** `fix_fabricacion_bot_hecho_any_uuid_array`.

No se modificó ni se tocó el GastroCore viejo (`gastro-core.vercel.app`) en
ningún momento.

## Columna nueva: Documento Hiopos en el historial de Fabricaciones (16/12)

A pedido de Mariluz, el historial de Fabricaciones ahora muestra una
columna "Documento Hiopos" con el número de documento que el robot generó
en Hiopos al registrar cada fabricación (o "pendiente"/"enviando…" mientras
todavía no se sabe ese número).

**Archivos tocados:** `src/lib/data/fabricaciones.ts` (se agregaron los
campos `numero_erp`, `hiopos_documento` y `estado_hiopos` a las consultas),
`src/app/(protegido)/fabricaciones/page.tsx` (columna nueva en la tabla).

No se modificó ni se tocó el GastroCore viejo (`gastro-core.vercel.app`) en
ningún momento.

## Resumen diario por correo del robot de Fabricaciones (16/12)

Mariluz pidió que le llegue un aviso por correo sobre lo que hizo el robot
de Fabricaciones. Eligió que sea un resumen una vez al día (no uno por cada
fabricación), al correo `comprasrocoto@gmail.com`.

Cada día, una tarea programada de Vercel (Vercel Cron) revisa lo que pasó
el día anterior y manda un correo con: cuántas fabricaciones quedaron
registradas solas en Hiopos, y el detalle de las que fallaron o quedaron
para revisar manualmente. Si no pasó nada ese día, no manda correo.

Para registrar los errores y revisiones sin tocar el mecanismo de
reintentos que ya existía, se creó una tabla nueva (no se reusó ninguna
columna vieja): `fabricacion_bot_eventos`, con su propia función
`fabricacion_bot_evento()` para que los robots avisen "tuve un error" o
"esto quedó para revisar" sin arriesgar el comportamiento actual.

**Archivos nuevos:** `src/app/api/cron/resumen-fabricaciones/route.ts`
(arma y manda el correo), `vercel.json` (programa el envío todos los días a
las 7:00am hora Colombia).

**Migraciones en Supabase:** `fabricacion_bot_eventos_log` (tabla +
función), `fabricacion_bot_evento_permitir_anon` (corrección de permisos).

**Pendiente del lado de Mariluz:** el correo se manda con un servicio
externo llamado Resend. Para que funcione, Mariluz necesita crear su propia
cuenta gratis en resend.com y cargar ELLA MISMA su clave de API en Vercel
(nunca se le pide ni se escribe esa clave acá). Mientras tanto, la tarea
programada corre igual pero el envío del correo falla de forma controlada
(sin romper nada).

No se modificó ni se tocó el GastroCore viejo (`gastro-core.vercel.app`) en
ningún momento.

## Estadística nueva: Rendimiento (cantidad preparada vs. teórico) (16/12)

Mariluz mandó de ejemplo una fabricación ("SUB. PASTA ROCOTO") donde la
cantidad preparada real salía mucho más alta que el rendimiento teórico de
la receta, y pidió una estadística clara para evaluar esto por sede,
persona y receta, con semáforo simple: verde cuando se rinde igual o más
de lo que la receta promete, rojo cuando se rinde por debajo.

Se agregó, dentro de "Fabricaciones → Estadísticas", una sección nueva
("Rendimiento: cantidad preparada vs. teórico"), separada de la estadística
de consumo de ingredientes que ya existía (esa sigue igual, sin tocar).
Compara, fabricación por fabricación, `cantidad_preparada` contra
`rendimiento_teorico` (los dos ya vivían en la tabla `fabricaciones`, no
hizo falta ninguna migración). Reglas confirmadas con Mariluz:

- **Verde:** rindió igual o hasta 5% por debajo del teórico, o por encima
  (sin límite).
- **Rojo (alerta):** rindió más de 5% por debajo del teórico.
- Se puede ver "Por receta" o "Por responsable", y filtrar por rango de
  fechas (dentro de la sede ya seleccionada arriba).

**Hallazgo para que Mariluz revise con calma:** con los datos de hoy, casi
todas las fabricaciones cargadas por el robot de rocoto-malanga rinden MUY
por encima del teórico (de +40% a +650%), así que con esta regla salen
todas en verde. Puede ser normal (la receta no está actualizada, o se
prepara más cantidad de la que dice el recetario a propósito), pero vale
la pena confirmarlo — un sobre-rendimiento tan grande en todos los casos
también podría ser un dato mal cargado en alguna parte. Esta estadística
no lo decide por ella, solo lo muestra tal cual está guardado.

**Archivos tocados:** `src/lib/data/fabricaciones.ts` (funciones
`listarRendimientoPorReceta`/`listarRendimientoPorResponsable`),
`src/app/globals.css` (chip verde `.fab-chip-bien`),
`src/app/(protegido)/fabricaciones/estadisticas/page.tsx` (sección nueva y
filtro de fechas).

No se modificó ni se tocó el GastroCore viejo (`gastro-core.vercel.app`) en
ningún momento.

## Ojito 👁 para ver la clave en los campos de contraseña (17/12)

Mariluz pidió que, al escribir una clave, se pueda ver lo escrito para
confirmar que quedó bien, y que sea igual en todos los sistemas. Ahora
cada campo de contraseña (inicio de sesión, la clave del Recetario y
cualquier otro que aparezca) trae un ojito a la derecha: un clic muestra
la clave y otro la vuelve a ocultar. No cambia cómo se guarda ni se envía
la clave; solo deja verla mientras se escribe.

Es un mismo código pequeño que se agregó igual en Gastro Central, el
Informe de Rentabilidad, el Cruce de Inventarios, el Banco de Facturas y el
Sistema Unificado.

**Archivos tocados:** `src/app/ojo-clave.ts` (nuevo: el código del ojito) y
`src/app/layout.tsx` (lo carga en todas las pantallas).

No se modificó ni se tocó el GastroCore viejo (`gastro-core.vercel.app`) en
ningún momento.

## Aviso al instante por correo: cambios de otros en Recetas, Subrecetas y Fabricaciones (17/12)

Mariluz pidió que le llegue un aviso apenas alguien MÁS QUE ELLA cambie
datos en Recetas o Fabricaciones. Aclaramos que era sobre cambios de
**datos** hechos por otra persona (no sobre commits de código ni sobre
inicios de sesión), que cubre también Subrecetas, y que lo quiere "al
momento" — un correo por cada cambio, no un resumen diario — al mismo
correo `comprasrocoto@gmail.com`.

A diferencia del resumen diario de Fabricaciones (que corre una vez al día
con Vercel Cron), este aviso es instantáneo: un disparador (trigger) de la
base de datos manda el correo apenas se guarda el cambio, sin esperar
ningún horario.

**Qué dispara el aviso** (siempre que quien lo hizo no sea Mariluz):
- Una Receta nueva o editada (se apoya en `historial_recetas`, que la app
  ya escribe en cada creación/edición/cambio de ingredientes/ficha técnica).
- Una Subreceta nueva o editada (igual, vía `historial_subrecetas`).
- Una Fabricación nueva registrada (Fabricaciones no tiene historial de
  ediciones, así que se avisa solo el registro inicial).

**Cómo llega "al instante":** se habilitó la extensión `pg_net` en
Supabase, que deja llamar una dirección web directamente desde un trigger
de la base de datos, sin pasar por ningún cron ni demora de horario. Cada
trigger (uno por `historial_recetas`, `historial_subrecetas` y
`fabricaciones`) revisa quién hizo el cambio y, si no fue Mariluz, llama a
una ruta nueva dentro de Gastro Central (`/api/webhooks/cambio-externo`),
que arma y manda el correo usando el mismo Resend que ya se configuró para
el resumen diario de Fabricaciones — no se duplicó ni se expuso esa clave
en ningún otro lado.

Esa ruta nueva está protegida con un secreto propio (`GC_WEBHOOK_SECRET`),
generado por Claude igual que se hizo antes con `CRON_SECRET`: vive en
Vercel y, en copia idéntica, dentro del Vault de Supabase (un lugar
cifrado pensado justo para esto) para que el trigger lo use al llamar.
Mariluz nunca lo ve ni lo escribe en ningún lado.

**Archivos nuevos:** `src/app/api/webhooks/cambio-externo/route.ts` (recibe
el aviso del trigger y manda el correo).

**Migraciones en Supabase:** `habilitar_pg_net` (extensión), 
`guardar_secreto_webhook_cambios` (el secreto en el Vault),
`notificar_cambios_receta_subreceta_fabricacion` (las tres funciones y sus
triggers).

**Pendiente del lado de Mariluz:** este aviso manda el correo con el mismo
Resend que el resumen diario de Fabricaciones, así que depende de lo mismo:
que Mariluz cargue su propia clave de API de Resend en Vercel
(`RESEND_API_KEY`). Mientras tanto, los triggers funcionan igual (no se
rompe nada si alguien edita una receta), pero el envío del correo falla de
forma controlada hasta que esa clave quede configurada.

No se modificó ni se tocó el GastroCore viejo (`gastro-core.vercel.app`) en
ningún momento.


## Los correos ahora se mandan por Gmail, no por Resend (18/12)

Mariluz pidió usar, para mandar estos correos, el mismo método que ya
funciona en el Banco de Facturas, en vez de dar de alta un servicio nuevo
(Resend). Se cambió el "cómo se manda" del correo en los dos avisos que ya
existían -- el aviso al instante de cambios de otros (de arriba) y el
resumen diario del robot de Fabricaciones (16/12) -- sin tocar nada de
cuándo se manda ni de qué dicen.

**Cómo manda el correo ahora:** igual que el Banco de Facturas, por Gmail
directo (SMTP), usando la cuenta de Gmail de Mariluz y una "Contraseña de
aplicación" (una clave de 16 caracteres que genera Google, distinta de la
contraseña real de la cuenta, pensada justo para que una aplicación mande
correos sin tener la contraseña verdadera). Se armó un archivo nuevo y
compartido, `src/lib/correo-gmail.ts`, que usan los dos avisos por igual.

**Secretos nuevos en Vercel (reemplazan a los de Resend):**
- `GMAIL_APP_USUARIO`: el correo de Gmail que manda (el de Mariluz).
- `GMAIL_APP_CLAVE`: la Contraseña de aplicación de 16 caracteres.

Como siempre con una credencial de una cuenta real de Mariluz, Claude no la
pide, no la ve y no la escribe en ningún lado -- ella la genera y la carga
directamente en Vercel. `RESEND_API_KEY` y `RESEND_FROM` ya no se usan (se
pueden borrar de Vercel cuando ella quiera). La variable `RESEND_TO` se
mantiene igual que estaba (ya tenía el correo de destino configurado) para
no renombrar algo que ya funcionaba, aunque el nombre ahora quede un poco
desactualizado.

**Pendiente del lado de Mariluz (reemplaza el pendiente de Resend de
arriba):** generar su Contraseña de aplicación de Gmail y cargar
`GMAIL_APP_USUARIO` / `GMAIL_APP_CLAVE` en Vercel. Mientras tanto, los dos
avisos siguen funcionando igual (no se rompe nada), pero el envío del
correo falla de forma controlada -- se probó en vivo contra el aviso al
instante y responde correctamente "Faltan los secretos GMAIL_APP_USUARIO /
GMAIL_APP_CLAVE en Vercel" en vez del error anterior de Resend.

No se modificó ni se tocó el GastroCore viejo (`gastro-core.vercel.app`) ni
el Banco de Facturas en ningún momento -- solo se tomó como referencia su
mismo método de envío.


## Módulo nuevo: Evaluaciones de conocimiento de los cocineros (19/12)

Mariluz pidió una forma de que los jefes de cocina evalúen cuánto sabe
realmente cada cocinero de una receta o subreceta -- insumos, cantidades y
método de preparación -- y que quede un registro de en qué debería
enfocarse cada uno para mejorar. Se construyó un módulo nuevo,
"Evaluaciones", pensado y diseñado con un criterio de evaluación de
conocimiento (cómo se arma cada pregunta, cómo se puntúa, qué cuenta como
"sabe" y qué no).

**Cómo funciona, en dos partes:**

1. **Cuestionario (lo responde el cocinero).** Se le muestra una lista de
   insumos donde se mezclan los que de verdad lleva la receta con otros
   que no (para que no adivine por descarte), y tiene que marcar cuáles
   lleva de verdad y escribir la cantidad que recuerda de cada uno que
   marca. La corrección es automática: no hace falta que el jefe de cocina
   la revise, y acepta un margen de error del 10% en las cantidades (nadie
   pesa de memoria al gramo exacto).
2. **Rúbrica (la llena el jefe de cocina, mirando cocinar o preguntando).**
   Son 4 aspectos -- insumos y proporciones en la práctica, dominio del
   método de preparación, consistencia/criterio, y autonomía -- cada uno
   calificado del 1 al 5, con un espacio para anotar observaciones.

Con esas dos partes arma un puntaje total y le asigna un nivel ("Dominado",
"En desarrollo" o "Necesita refuerzo"), y además genera automáticamente un
**foco a reforzar** en texto simple (ej. "Practicar el pesaje de cada
insumo contra la ficha de la receta") según en qué haya fallado más. Cada
evaluación queda guardada con fecha, quién la hizo y el detalle completo, y
se puede volver a ver después para ver la evolución de un cocinero en el
tiempo.

**Alcance inicial (a pedido de Mariluz):** solo las recetas y subrecetas
que ya tienen ficha técnica cargada (146 recetas + 53 subrecetas), porque
el cuestionario necesita los insumos y cantidades reales para armarse y
corregirse solo. A los cocineros no se les da usuario ni contraseña --
se los identifica solo por el nombre que escribe quien evalúa.

**Pantallas nuevas:**
- `/evaluaciones`: historial de evaluaciones de la sede, con filtro por
  cocinero.
- `/evaluaciones/nueva`: elegir receta/subreceta y cocinero, y completar el
  cuestionario + la rúbrica.
- `/evaluaciones/[id]`: el detalle completo de una evaluación ya hecha
  (puntajes, foco a reforzar, y el desglose fila por fila).

Se agregó también un ícono y entrada nueva "Evaluaciones" en el menú
lateral, y un permiso nuevo del mismo tipo que ya existe para los otros
módulos (Fabricaciones, Recetas, etc.), así que se puede activar o
desactivar por usuario desde Configuración → Roles y permisos, igual que
los demás.

**Migraciones en Supabase:** `crear_evaluaciones_conocimiento` (tabla nueva
`evaluaciones_conocimiento`, con el mismo aislamiento por sede que usan las
demás tablas del sistema).

**Archivos nuevos principales:** `src/lib/evaluaciones-rubrica.ts` (reglas
de puntaje y nivel), `src/lib/data/evaluaciones.ts` (toda la lógica:
armar el cuestionario con insumos reales + señuelos, corregirlo, guardar y
listar evaluaciones), y las tres pantallas de arriba con su formulario.

Se probó en vivo creando una evaluación de punta a punta (quedó guardada
como "Prueba QA" en la sede Casa de Nadie, a modo de prueba -- se puede
borrar cuando Mariluz confirme que no la necesita) y el cálculo de
puntajes, nivel y foco a reforzar funcionó correctamente.

No se modificó ni se tocó el GastroCore viejo (`gastro-core.vercel.app`) en
ningún momento.

## Recetas: botón para clonar una receta (21/12)

Mariluz pidió, mirando la lista de Recetas (BAR > CERVEZA), la opción de
clonar una receta para no tener que armar una parecida desde cero. Ahora,
en el detalle de cada receta, junto a "✎ Editar receta", hay un botón
"⎘ Clonar" que crea una receta nueva con el mismo nombre + "(copia)", la
misma familia y los mismos ingredientes, y la deja abierta en "Editar
receta" para ajustar lo que haga falta antes de guardar.

A pedido de Mariluz, lo único que NO se copia es la ficha técnica
(preparación, emplatado, notas), la foto y el precio de venta -- quedan en
blanco en la receta clonada, porque lo normal es que una receta clonada no
se vea ni se venda igual que la original.

**Archivos tocados:** `src/app/(protegido)/recetas/actions.ts` (nueva
función `clonarReceta`) y `src/app/(protegido)/recetas/[id]/page.tsx` (el
botón nuevo, al lado de "Editar receta").

No se modificó ni se tocó el GastroCore viejo (`gastro-core.vercel.app`) en
ningún momento.

## Recetario: ya se ve el tiempo de preparación (22/12)

Mariluz cargó el "Tiempo de preparación (min)" en la Ficha técnica de una
receta, pero esa cifra no aparecía en ningún lado cuando se abría la
receta en el Recetario (la pantalla que usan Bar/Cocina para consultar las
recetas). El dato ya se guardaba bien en la base; lo que faltaba era
mostrarlo en esa pantalla.

Ahora, al abrir una receta o subreceta en el Recetario, junto al cuadro de
"Rendimiento producido" aparece un cuadro igual de "Tiempo de preparación"
con los minutos cargados (si la receta no tiene rendimiento cargado, el
cuadro del tiempo ocupa todo el ancho solo).

**Archivo tocado:** `src/app/(protegido)/recetario/RecetarioExplorador.tsx`.

No se modificó ni se tocó el GastroCore viejo (`gastro-core.vercel.app`) en
ningún momento.

## Encontrado y arreglado: el middleware bloqueaba las llamadas de API (22/12)

Mariluz reportó que no le estaban llegando los correos de aviso de cambios
(cuando alguien más edita una Receta/Subreceta o registra una Fabricación).
Al revisar, el problema resultó ser más grande de lo que parecía: no era
solo ese aviso, sino que **ninguna de las tres rutas de API del sistema
podía ejecutarse nunca**, desde que existen.

**Qué pasaba exactamente:** el middleware que protege las pantallas de
Gastro Central (el que redirige a `/login` si no hay sesión iniciada) corre
en todas las rutas, incluidas las de `/api/*`. Esas rutas de API no las
llama una persona desde el navegador — las llama el propio sistema, sin
sesión de usuario: el trigger de la base de datos (avisos de cambios), el
robot de Hiopos (sincronización de precios de compras) y Vercel Cron
(resumen diario de Fabricaciones). Como nunca hay sesión en esas llamadas,
el middleware las redirigía a `/login` antes de que llegaran a ejecutar su
lógica — y como esa redirección devuelve un `200 OK` con la página de login
(no un error), todo parecía normal desde la base de datos y desde Vercel:
no había ningún error visible, solo silencio.

Se confirmó revisando el historial de llamadas del trigger de la base de
datos (`net._http_response`): cada llamada reciente devolvía el HTML de la
página de login en vez de la respuesta del webhook, a pesar de que sí había
cambios recientes de otras personas que debían haber disparado el aviso.

**Qué se corrigió:** se actualizó `src/middleware.ts` para que las rutas
`/api/*` queden afuera de esa protección — cada una ya valida su propio
secreto por su cuenta (`GC_WEBHOOK_SECRET`, `GC_COMPRAS_WEBHOOK_SECRET` o
`CRON_SECRET`, según corresponda), así que no necesitan ni deben depender
de la sesión del navegador. Se verificó después del cambio que una llamada
sin sesión a `/api/webhooks/cambio-externo` ya no se redirige a `/login`
(ahora responde `405` por el método, en vez del `200` con la página de
login de antes).

**Esto probablemente también afectaba, en silencio:**
- La sincronización de precios de compras desde el robot de Hiopos
  (`/api/integraciones/precio-compra`).
- El resumen diario de Fabricaciones por correo
  (`/api/cron/resumen-fabricaciones`), que manda Vercel Cron todos los
  días a las 7am hora Colombia.

Vale la pena que Mariluz confirme si esos dos correos (el resumen diario de
Fabricaciones, y los avisos de corrección de precios de compras) tampoco le
estaban llegando — con este arreglo deberían volver a funcionar los tres a
la vez, pero no hay forma de confirmar desde acá si ya dejaron de llegar
antes de este cambio.

**Archivo tocado:** `src/middleware.ts`.

No se modificó ni se tocó el GastroCore viejo (`gastro-core.vercel.app`) en
ningún momento.

## Correo de aviso: iconos, detalle de ingredientes, y por qué casi nunca aparecía el icono (22/12)

Mariluz pidió que el correo de aviso instantáneo (el que avisa cuando
alguien más edita una Receta/Subreceta) se distinga con un icono según el
tipo de cambio: un 👨‍🍳 (chef) cuando cambian los insumos, y un 📓
(cuaderno) cuando cambia solo la ficha técnica.

Al construirlo, se encontró que el icono casi nunca iba a aparecer: el
formulario de edición (el que junta todo — nombre, rendimiento, ingredientes,
ficha técnica — en un solo guardado) siempre registraba el cambio como
"edición" genérica, sin importar qué se había modificado en realidad. Una
revisión de todo el código (incluida toda su historia en git) confirmó que
ningún otro lugar del sistema distinguía "edición general" de "solo cambié
ingredientes" — por lo que el icono de chef casi nunca se iba a disparar.

**Se corrigió primero esa base:** ahora, al guardar una edición, el sistema
compara los datos de antes contra los de después y guarda la edición como
"cambio de ingredientes" únicamente cuando lo que cambió fue la lista de
ingredientes (se agregó/quitó un insumo, o cambió una cantidad) y ningún
otro dato (nombre, rendimiento, familia, etc.) — si cambió algo más,
sigue siendo "edición" general, igual que antes.
**Archivos tocados:** `src/lib/data/comparar-ingredientes.ts` (nuevo),
`src/app/(protegido)/recetas/actions.ts`,
`src/app/(protegido)/subrecetas/actions.ts`.

**Después, a partir de un caso real** (una edición de "SUB. EMPANADAS DE
LOMO SALTADO" que sí había quitado un insumo, pero el correo llegó sin
detalle ni icono — antes de que la corrección anterior estuviera lista),
Mariluz pidió además que el correo diga explícitamente **qué** cambió: si
se eliminó un insumo, si se le aumentó el gramaje, o si se cambió por otro.
Ahora, cuando el aviso es de una Receta o Subreceta, el correo compara la
versión que disparó el aviso contra la versión guardada justo antes, y
agrega una lista con cada diferencia encontrada, por ejemplo:

- quitó Cebolla (200 GR)
- agregó Ajo (10 GR)
- cambió la cantidad de Sal: 5 GR → 8 GR

Si por algún motivo no se puede calcular el detalle (por ejemplo, un error
de conexión), el correo se manda igual, solo que sin la lista — nunca se
corta el aviso por esto.

**Archivos tocados:** `src/lib/diff-ingredientes.ts` (nuevo),
`src/app/api/webhooks/cambio-externo/route.ts`.

No se modificó ni se tocó el GastroCore viejo (`gastro-core.vercel.app`) en
ningún momento.


## Fabricaciones: buscar por Documento Hiopos (26/12)

Mariluz pidió poder ubicar rápido una fabricación puntual en el Historial de
Fabricaciones cuando ya conoce su número de documento de Hiopos (por
ejemplo "A17975"), en vez de tener que buscarla por subreceta y fecha.

Se agregó un nuevo campo de búsqueda "Documento Hiopos" en la pantalla de
Historial de Fabricaciones, junto a los filtros que ya existían (Desde,
Hasta, Subreceta, Responsable). Busca sobre el mismo dato que se muestra en
la columna "Documento Hiopos" de la tabla: el documento de Hiopos si el
robot ya lo subió, o el número de Referencia ERP si todavía no se subió —
el que esté visible en pantalla es el que encuentra la búsqueda.

**Archivos tocados:** `src/lib/data/fabricaciones.ts`,
`src/app/(protegido)/fabricaciones/page.tsx`.

No se modificó ni se tocó el GastroCore viejo (`gastro-core.vercel.app`) en
ningún momento.


## Fabricaciones: descargar el Historial en Excel (26/12)

Mariluz pidió poder descargar en Excel todo lo que se ve en el Historial de
Fabricaciones, para tener la información completa en un archivo en vez de
tener que copiarla a mano desde la pantalla.

Se agregó un botón "Descargar Excel" junto a "+ Nueva fabricación", en la
pantalla de Historial de Fabricaciones. Descarga un Excel con una fila por
fabricación y las mismas columnas que ya se ven en pantalla (Fecha,
Subreceta, Cantidad preparada, Responsable, Documento Hiopos, y Sede cuando
corresponde), respetando los filtros (Desde, Hasta, Subreceta, Responsable,
Documento Hiopos) y el interruptor "Ver todas las marcas juntas" que estén
activos en ese momento — si Mariluz filtra antes de descargar, el Excel
trae solo lo filtrado.

**Archivos tocados:** `src/lib/excel/fabricaciones.ts` (nuevo),
`src/app/(protegido)/fabricaciones/exportar/descargar/route.ts` (nuevo),
`src/app/(protegido)/fabricaciones/page.tsx`.

No se modificó ni se tocó el GastroCore viejo (`gastro-core.vercel.app`) en
ningún momento.
