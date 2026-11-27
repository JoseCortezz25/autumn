# Notacion — Inventario de funcionalidades

Inventario completo de lo que hace la app, por actor. Cada ítem dice **qué es**, **qué lo dispara (causa)** y **qué se espera que haga**.

**Actores**

| Actor             | Quién es                                                                                                        |
| ----------------- | --------------------------------------------------------------------------------------------------------------- |
| **Usuario**       | La persona que usa la app de escritorio en su PC (macOS, Windows o Linux).                                       |
| **Agente IA**     | Un coding agent (Claude Code, Claude Desktop, Cursor, VS Code, opencode, Codex) conectado por el servidor MCP.   |
| **Sistema**       | El núcleo de la app (Rust + SQLite) y los procesos automáticos: autoguardado, detección de cambios, validación. |

Atajos: `⌘` en macOS equivale a `Ctrl` en Windows/Linux, salvo donde dice `Ctrl` explícito.

---

## 1. Usuario — Notas

| ID     | Qué es                         | Causa (disparador)                                                                  | Resultado esperado                                                                                                                                            |
| ------ | ------------------------------ | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RF-N01 | Crear nota                     | `⌘N`, "New note" en el panel, botón central del Home, palette, `+` en un grupo       | Se crea una nota vacía, se abre y el foco queda en el título. Si se creó desde un grupo, queda dentro de ese grupo.                                            |
| RF-N02 | Crear nota con transición      | Botón central "New note" del Home (solo ese punto de entrada)                       | Se reproduce la marea ASCII (< 1 s) mientras la nota se crea en paralelo; al retirarse se ve la nota con el título enfocado. Clic o tecla la salta.             |
| RF-N03 | Editar título                  | Escribir en el título de la nota                                                     | El título se guarda al confirmar (Enter, blur, cambio de nota, cierre). Si queda vacío se guarda como "Untitled". Títulos largos pasan de línea, no se cortan. |
| RF-N04 | Editar contenido               | Escribir en el editor                                                                | El contenido se autoguarda (~600 ms después de dejar de escribir) y también al salir del editor, cambiar de modo, cambiar de nota o cerrar la ventana.        |
| RF-N05 | Abrir nota (sin pestaña)       | Un clic en una nota (panel, palette, wikilink, grafo)                               | La nota se muestra. Si hay una pestaña activa, la reemplaza; si no, se muestra sin pestaña.                                                                    |
| RF-N06 | Eliminar nota                  | Menú `⋯` de la nota → Delete, con confirmación                                      | La nota se borra. Si estaba abierta, se cierra su pestaña/panel y se vuelve al estado vacío (nunca se auto-selecciona otra).                                   |
| RF-N07 | Mover nota a un grupo          | Menú `⋯` → Move to (submenú al hacer clic: los grupos y "Ungrouped", el actual marcado), o arrastrar la nota (desde el panel o una pestaña) sobre un grupo | La nota pasa al grupo destino (o a "Ungrouped").                                                                                                              |
| RF-N08 | Exportar nota a `.md`          | Botón de descarga en la barra de la nota, menú `⋯` → Export → Markdown (.md), palette | Se elige carpeta y se guarda una copia `.md` con nombre seguro (sin colisiones). La nota sigue en SQLite.                                                      |
| RF-N09 | Volver arriba                  | Botón flecha que aparece al bajar ≥ 600 px (o 1,5 pantallas)                        | Sube al inicio de la nota con animación propia hasta llegar a 0. Rueda, trackpad o tecla la interrumpen. Sin animación si el sistema pide movimiento reducido. |
| RF-N10 | Notas recientes                | Abrir una nota (panel, pestañas, palette, wikilink, grafo, arrastre) o modificarla   | Sección "Recent" arriba del panel: hasta 10 notas (subnotas incluidas, sin las fijadas en Pinned) ordenadas por lo más nuevo entre última apertura y última edición, con pista gris (título del padre o grupo). Colapsable (se recuerda); se oculta al filtrar o si no hay notas; las borradas desaparecen. |
| RF-N11 | Fijar notas                    | Menú `⋯` de la nota (árbol, Pinned, Recent) → Pin/Unpin note, palette (nota activa) | Sección "Pinned" arriba de "Recent": notas fijadas por orden de fijado (la nueva va al final), sin tope, con la misma pista gris. Se guarda en SQLite (`pinned_at`), sin cambiar `version` ni la fecha de edición; colapsable (se recuerda); se oculta al filtrar o si está vacía. |

## 2. Usuario — Grupos

| ID     | Qué es                | Causa                                          | Resultado esperado                                                                         |
| ------ | --------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------ |
| RF-G01 | Crear grupo           | "New group" en el panel, palette               | Diálogo para el nombre (máx. 80 caracteres); el grupo aparece en el panel.                 |
| RF-G02 | Renombrar grupo       | Menú `⋯` del grupo → Rename                    | El grupo cambia de nombre.                                                                  |
| RF-G03 | Eliminar grupo        | Menú `⋯` del grupo → Delete, con confirmación  | El grupo se elimina.                                                                        |
| RF-G04 | Crear nota en grupo   | `+` al pasar el mouse sobre el grupo, palette  | Nota nueva dentro de ese grupo.                                                             |
| RF-G05 | Colapsar/expandir     | Clic en el título del grupo                    | Se ocultan/muestran sus notas; un grupo colapsado mantiene visible su chevron.             |
| RF-G06 | Exportar grupo        | Menú `⋯` del grupo → Export → Markdown (.md)   | Se exportan todas sus notas como archivos `.md` a la carpeta elegida.                       |
| RF-G07 | Mostrar más/menos     | Botón "Show more" / "Show less" al final del grupo | Cada grupo muestra sus primeras 7 notas; 'Show more' muestra el resto y 'Show less' vuelve a 7. Sin botón si tiene 7 o menos. La nota abierta siempre queda visible. No aplica a la búsqueda ni a Pinned/Recent. |

## 3. Usuario — Editor

| ID     | Qué es                         | Causa                                                                       | Resultado esperado                                                                                                                                         |
| ------ | ------------------------------ | --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RF-E01 | Modo Live (por defecto)        | Abrir una nota                                                              | Markdown renderizado mientras se edita, estilo Obsidian: la sintaxis se oculta salvo en la línea donde está el cursor.                                      |
| RF-E02 | Modo Raw                       | Toggle `</>` / ojo en la barra, `⌘E`, palette                               | Se ve y edita el Markdown en crudo. El modo se recuerda por nota.                                                                                          |
| RF-E03 | Solo Live (ajuste)             | Settings → General → Editing mode: "Live only"                              | Se oculta el toggle Raw/Live.                                                                                                                              |
| RF-E04 | Formato con atajos             | `⌘B` negrita, `⌘I` cursiva, `⌘⇧X` tachado, `⌘U` subrayado, `⌘⇧C` código, `⌘K` enlace, `⌘⌥1–3` títulos, `⌘⇧8/7/9` listas/tareas, `⌘⇧.` cita, `⌘Enter` marcar tarea | Se aplica/quita el formato sobre la selección o la línea. El subrayado se guarda como `++texto++` (sin HTML). |
| RF-E05 | Barra flotante                 | Seleccionar texto (o `Alt+F10` para enfocarla)                              | Aparece una barra con negrita, cursiva, tachado, subrayado, código, enlace, títulos y resaltado.                                                                      |
| RF-E06 | Menú slash                     | Escribir `/` al inicio de línea                                             | Menú con: H1–H3, lista, lista numerada, tareas, cita, bloque de código, tabla, separador, tabla de contenido, imagen, wikilink; en Live (editor de bloques) también "2 columns" … "5 columns", cada comando con su icono. |
| RF-E07 | Tareas (checkbox)              | `- [ ]` o `/tasks`, clic en el checkbox                                     | Checkbox grande; al marcar, el texto se tacha.                                                                                                             |
| RF-E08 | Tabla de contenido             | Línea `[TOC]` o `/toc`                                                      | Widget con los títulos ATX numerados (1., 1.1, 1.1.1); clic salta al título. Al exportar queda `[TOC]` literal.                                            |
| RF-E09 | Resaltado de código            | Bloque ```` ```lenguaje ````                                                | Colores de sintaxis por lenguaje (incluye alias como py, rs, md, kt, golang), en claro y oscuro.                                                           |
| RF-E10 | Resaltado de texto             | `==texto==` (amarillo) o `=={orange\|red\|pink\|purple\|blue\|teal\|green\|gray}texto==`, swatches de la barra, `⌘⇧H` | Fondo de color y texto del mismo tono, contraste AA. Colores desconocidos quedan como texto literal.                                  |
| RF-E11 | Citas (callouts)               | Línea con `>`; `> [!callout <color> <emoji>]`                               | Bloque con barra lateral y color por tipo. El emoji se elige desde un selector con búsqueda, categorías y recientes (Iconify Fluent Emoji Flat); los seis iconos anteriores (`lightbulb`, `warning`, `info`, `check`, `star`, `pin`) siguen siendo válidos y muestran su emoji equivalente. |
| RF-E12 | Imágenes: insertar             | Arrastrar/pegar imagen en el editor, `/image`                               | La imagen se guarda en SQLite (PNG/JPEG/GIF/WebP, ≤ 10 MB, firma validada, sin SVG) y se inserta como `notacion-image://<uuid>`.                          |
| RF-E13 | Imágenes: tamaño               | Clic en la imagen → presets 25/50/75/100 % u Original; arrastrar barras laterales o punto de esquina; doble clic = reset | Ancho entre 80 px y el ancho de la columna; se guarda como `![alt\|300](…)` (compatible Obsidian); un solo paso de deshacer. |
| RF-E14 | Imágenes en listas             | Imagen dentro de un bullet                                                  | Se muestra con su proporción real (no aplastada).                                                                                                          |
| RF-E15 | Enlaces externos               | Clic en un enlace (`⌘+clic` en modo edición)                                | Se abre en el navegador del sistema.                                                                                                                       |
| RF-E16 | Buscar en la nota              | `⌘F` con una nota abierta (en split, la del panel enfocado), palette        | Barra sobre el editor: resalta todas las coincidencias (sin distinguir mayúsculas ni tildes: "nacio" encuentra "nació"), contador "3 of 12", Enter/⇧Enter siguiente/anterior (vuelve al inicio), Esc cierra y deja la coincidencia seleccionada. Raw y Live. |
| RF-E17 | Columnas                       | Arrastrar un bloque (⋮⋮) al borde izquierdo o derecho de otro bloque, `/2 columns` … `/5 columns`, o escribir el Markdown (`:::: columns` / `::: column` … `:::` / `::::`, Pandoc) | En Live, 2–5 columnas lado a lado (anchos iguales, o `{.column width="40%"}`), apiladas en paneles angostos. Cualquier bloque va dentro de una columna; no se anidan. Arrastrar mueve bloques entre columnas y hacia dentro/fuera; una columna vacía desaparece y con una sola columna los bloques vuelven al nivel superior; el menú del bloque tiene "Delete columns". El Markdown sin editar no cambia y los fences se conservan tal como se escribieron. Raw muestra el texto; la exportación PDF pone las columnas lado a lado. |

## 4. Usuario — Referencias entre notas (wikilinks) y grafo

| ID     | Qué es                 | Causa                                                    | Resultado esperado                                                                                                     |
| ------ | ---------------------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| RF-L01 | Referenciar nota       | Escribir `[[` (autocompletado) o `[[Título\|alias]]`      | Se crea un enlace a la nota por título.                                                                                |
| RF-L02 | Navegar referencia     | Clic (o `⌘+clic` mientras se edita) en un wikilink       | Abre la nota referenciada. Si no existe, ofrece crearla. Enlaces rotos se ven punteados.                              |
| RF-L03 | Renombrado propagado   | Cambiar el título de una nota referenciada               | Las referencias `[[…]]` en otras notas se actualizan.                                                                 |
| RF-L04 | Backlinks              | Abrir una nota                                           | Sección "Linked mentions" al final con las notas que la referencian y un extracto; colapsable.                        |
| RF-L05 | Vista de grafo         | `⌘G`, botón grafo en la barra de iconos o de la nota      | Grafo de notas conectadas (local alrededor de la nota o global), con búsqueda; clic abre la nota. Se cierra con `⌘G`/`⌘W`. |

## 5. Usuario — Navegación, pestañas y split

| ID     | Qué es                     | Causa                                                                                     | Resultado esperado                                                                                                                                         |
| ------ | -------------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RF-T01 | Abrir en pestaña           | Doble clic (o `⌘+clic`) en una nota del panel                                              | La nota se abre en su propia pestaña, o se enfoca la pestaña que ya la tiene. Nunca hay dos editores sobre la misma nota.                                 |
| RF-T02 | Pestañas en la barra       | Tener ≥ 1 pestaña                                                                          | En macOS las pestañas van en la fila de los botones de ventana; en Windows/Linux, debajo de la barra nativa. Título con elipsis, hint `⌘1…⌘9`, `×` al pasar el mouse. Sin pestañas, la barra queda vacía. |
| RF-T03 | Cambiar de pestaña         | Clic en la pestaña, `⌘1`…`⌘9`, flechas con foco en la barra                                | Se muestra esa nota.                                                                                                                                       |
| RF-T04 | Cerrar pestaña             | `×`, `⌘W`                                                                                  | Se cierra la pestaña activa (va a su pareja de split o a la última usada). Si no hay pestaña activa, `⌘W` no hace nada (nunca cierra la ventana).           |
| RF-T05 | Split view                 | Botón split (requiere dos notas en pestañas)                                              | Dos notas lado a lado, agrupadas como un solo chip partido en la barra. Divisor arrastrable (mín. ~320 px por panel), doble clic = 50/50, flechas con foco. |
| RF-T06 | Quitar split               | Mismo botón o control del chip                                                            | Las dos notas vuelven a ser pestañas separadas y se ve solo la enfocada.                                                                                   |
| RF-T07 | Split arrastrando          | Arrastrar una nota (panel o pestaña) sobre un lado de la nota abierta, o sobre un panel   | Crea el split con la nota en ese lado, o reemplaza la nota del panel. Si ya estaba en el otro panel, se intercambian.                                     |
| RF-T08 | Restaurar sesión           | Reabrir la app                                                                             | Se restauran pestañas, pestaña activa, split y proporción. Notas que ya no existen se descartan.                                                          |
| RF-T09 | Ir al Home                 | `⌘D`, botón Home de la barra de iconos, nombre "Notacion" del panel, palette              | Se muestra el Home; las pestañas quedan sin activa.                                                                                                        |
| RF-T10 | Command palette            | `⌘P`                                                                                       | Buscador difuso (sin acentos) de notas recientes y comandos: Home, grafo, ajustes, nueva nota/en grupo/grupo, panel, modo editor, buscar en la nota, tema, exportar, recargar, split, hojas. Enter ejecuta, Esc cierra. |
| RF-T11 | Mostrar/ocultar panel      | `⌘S` (o `⌘\`), botón en la barra superior                                                  | Se oculta/muestra el panel de notas; la barra de iconos queda siempre visible. Sin parpadeo del contenido.                                                |
| RF-T12 | Filtrar notas              | Lupa del panel, `⇧⌘F` (o `⌘F` sin nota abierta)                                            | Aparece el filtro (busca en títulos y contenido). Esc con filtro vacío lo oculta; `×` limpia la búsqueda.                                                 |

## 6. Usuario — Apariencia y ambiente

| ID     | Qué es                   | Causa                                                    | Resultado esperado                                                                                                                                             |
| ------ | ------------------------ | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RF-A01 | Tema claro/oscuro/sistema | Botón de tema en la barra de iconos (cicla), palette, Settings | Cambia el tema; "sistema" sigue al SO. La preferencia se guarda en SQLite.                                                                                |
| RF-A02 | Onda ASCII en el Home    | Clic en el fondo del Home                                | Onda de agua natural con caracteres ASCII; la forma cambia en cada clic.                                                                                       |
| RF-A03 | Hojas que caen           | `Ctrl+L` (Ctrl físico en todos los SO), palette           | Hojas ASCII detalladas (4 especies) empiezan a caer de a poco, meciéndose y girando, sin bloquear clics ni escritura. Máx. 28 (8 con movimiento reducido). |
| RF-A04 | Apagar hojas             | `Ctrl+L` otra vez, palette                               | No aparecen nuevas; las que caen siguen hasta salir de la pantalla y ahí desaparecen. El loop se detiene al salir la última.                                   |

## 7. Usuario — Ajustes (`⌘,`)

| ID     | Qué es                     | Causa                               | Resultado esperado                                                                                                                                                  |
| ------ | -------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RF-S01 | General                    | Pestaña General                     | Tema, modo de edición (Raw & live / Live only), exportar todas las notas.                                                                                          |
| RF-S02 | Atajos                     | Pestaña Shortcuts                   | Lista de todos los atajos de la app y del editor, con la tecla correcta por SO.                                                                                    |
| RF-S03 | Estadísticas               | Pestaña Stats                       | Heatmap tipo GitHub de notas creadas por día y totales.                                                                                                            |
| RF-S04 | AI / MCP: estado           | Pestaña AI / MCP                    | Muestra la ruta del servidor MCP y de la base de datos, cada una con botón Copiar.                                                                                  |
| RF-S05 | AI / MCP: Ask your agent   | Sección "Ask your agent" → Copy     | Prompt listo para pegar en cualquier agente soportado: el agente detecta cuál es, agrega solo la entrada `notacion` a su config sin tocar el resto y explica cómo verificar. |
| RF-S06 | AI / MCP: config manual    | Select de proveedor                 | Pasos y snippet de config exactos para Claude Code, Claude Desktop, Cursor, VS Code, opencode o Codex CLI, con botón Copiar.                                       |
| RF-S07 | AI / MCP: herramientas     | Sección Tools                       | Las 14 herramientas agrupadas (lectura / escritura / destructivas) con descripción expandible, avisos de seguridad y prompts de ejemplo copiables.                 |

## 8. Usuario — Sincronización

| ID     | Qué es                 | Causa                                                    | Resultado esperado                                                                                                     |
| ------ | ---------------------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| RF-Y01 | Recargar notas         | `⌘R` / `Ctrl+R`, palette                                 | Recarga lista, grupos, backlinks, grafo y notas abiertas sin pisar ediciones no guardadas; muestra "Notes reloaded". No recarga la ventana. |
| RF-Y02 | Ver cambios externos   | Un agente IA modifica notas por MCP                      | Ver RF-SY01: la app se actualiza sola en ~1 s.                                                                         |

---

## 9. Agente IA (MCP)

Proceso separado (stdio) que comparte el mismo archivo SQLite. Solo expone estas herramientas; no hay SQL crudo ni acceso a archivos.

| ID     | Herramienta          | Tipo        | Causa                                       | Resultado esperado                                                                                     |
| ------ | -------------------- | ----------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| RF-M01 | `list_notes`         | Lectura     | El agente pide listar notas                 | Devuelve notas (opcionalmente por grupo) con id, título, grupo y fechas.                               |
| RF-M02 | `get_note`           | Lectura     | Pide una nota                               | Devuelve título, contenido Markdown y `version`.                                                      |
| RF-M03 | `search_notes`       | Lectura     | Busca texto                                 | Hasta 500 resultados por título/contenido (consulta ≤ 200 caracteres).                                |
| RF-M04 | `list_groups`        | Lectura     | Lista grupos                                | Devuelve los grupos en orden.                                                                          |
| RF-M05 | `get_backlinks`      | Lectura     | Pide quién enlaza a una nota                | Notas que la referencian con `[[…]]`.                                                                  |
| RF-M06 | `get_note_graph`     | Lectura     | Pide el grafo                               | Nodos y enlaces (local o global).                                                                      |
| RF-M07 | `create_note`        | Escritura   | Crea una nota                               | Nota nueva (título ≤ 200, contenido ≤ 1 MB, grupo opcional existente).                                |
| RF-M08 | `append_to_note`     | Escritura   | Agrega texto al final                       | Añade contenido sin reemplazar lo existente.                                                          |
| RF-M09 | `move_note_to_group` | Escritura   | Mueve una nota                              | La nota cambia de grupo.                                                                               |
| RF-M10 | `create_group`       | Escritura   | Crea grupo                                  | Grupo nuevo (≤ 80 caracteres, máx. 500 grupos).                                                        |
| RF-M11 | `rename_group`       | Escritura   | Renombra grupo                              | Nuevo nombre.                                                                                          |
| RF-M12 | `update_note`        | Destructiva | Reemplaza título/contenido                  | Exige la `version` actual; si el usuario cambió la nota entre medio, falla con `conflict` (nunca pisa en silencio). |
| RF-M13 | `delete_note`        | Destructiva | Borra una nota                              | La nota se elimina; la app cierra su pestaña.                                                          |
| RF-M14 | `delete_group`       | Destructiva | Borra un grupo                              | El grupo se elimina.                                                                                   |
| RF-M15 | `pin_note` / `unpin_note` | Escritura | Fija o quita una nota de "Pinned" | Idempotente; no cambia `version` ni `updatedAt`. `list_notes`, `search_notes` y `get_note` devuelven `pinnedAt`. |

## 10. Sistema (automático)

| ID      | Qué es                         | Causa                                                  | Resultado esperado                                                                                                    |
| ------- | ------------------------------ | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| RF-SY01 | Detección de cambios externos  | Otro proceso (MCP) hace commit en SQLite               | Rust detecta el cambio (`PRAGMA data_version`), emite `notes-changed` y la UI recarga lista y nota abierta sin pisar ediciones locales ni entrar al historial de deshacer. |
| RF-SY02 | Autoguardado                   | Edición, blur, cambio de modo/nota, cierre de ventana  | Ninguna edición se pierde; el cierre espera a que termine el guardado pendiente.                                       |
| RF-SY03 | Concurrencia optimista         | Dos escritores sobre la misma nota                     | `notes.version` detecta el choque y devuelve `conflict` en vez de sobrescribir.                                        |
| RF-SY04 | Validación en 4 niveles        | Cualquier comando de la UI o del MCP                   | Forma, límites, invariantes (existe la nota/grupo) y autoridad (permiso del comando) se validan en Rust/MCP.           |
| RF-SY05 | Índice de enlaces              | Guardar una nota con `[[…]]`                           | Se actualiza la tabla de enlaces (máx. 1000 por nota) usada por backlinks y grafo.                                     |
| RF-SY06 | Compatibilidad de esquema      | Arranque del MCP                                       | El MCP se niega a correr si `PRAGMA user_version` no coincide con su esquema.                                          |
| RF-SY07 | Menú nativo (macOS)            | Arranque de la app                                     | Menú estándar (Edit con copiar/pegar/deshacer, Quit `⌘Q`) sin `⌘W` en "Close Window", para que `⌘W` cierre pestañas. |

---

## 11. Requerimientos no funcionales

| ID      | Categoría          | Requerimiento                                                                                                                                       |
| ------- | ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| RNF-01  | Local-first        | Todos los datos (notas, grupos, imágenes, preferencias) viven en un SQLite local. No hay nube ni cuentas.                                           |
| RNF-02  | Multiplataforma    | Funciona en macOS, Windows y Linux; atajos y layout se adaptan a cada SO.                                                                          |
| RNF-03  | Seguridad – datos  | SQL siempre parametrizado; los DTO y resultados MCP no exponen SQL ni errores crudos. Excepción decidida: el panel AI / MCP muestra la ruta de la base. |
| RNF-04  | Seguridad – render | HTML de Markdown sanitizado, sin scripts; CSP explícita; imágenes remotas bloqueadas; imágenes solo desde SQLite por UUID.                          |
| RNF-05  | Seguridad – permisos | Cada comando Tauri tiene permiso explícito solo para la ventana `main`; el MCP no tiene capacidades que la UI no tenga.                           |
| RNF-06  | Integridad         | Escrituras transaccionales, WAL, `busy_timeout` 5 s, concurrencia optimista; nunca se pierden ediciones sin guardar.                                |
| RNF-07  | Límites            | Título ≤ 200, contenido ≤ 1 MB, imagen ≤ 10 MB, grupo ≤ 80 caracteres, ≤ 500 grupos, búsqueda ≤ 200 caracteres / 500 resultados.                   |
| RNF-08  | Rendimiento        | Sin parpadeo al ocultar el panel o cambiar de foco (los editores no se remontan); animaciones con un solo loop y pausadas con la ventana oculta.    |
| RNF-09  | Accesibilidad      | Navegación por teclado, roles ARIA (tabs, combobox, separator), etiquetas con atajos, contraste AA en resaltados, respeto a movimiento reducido.     |
| RNF-10  | Ventana            | Tamaño inicial 1180×760; mínimo 620×480; el título y la barra se adaptan sin cortar ni solaparse.                                                   |
| RNF-11  | Apariencia         | Diseño minimalista con tokens de color en claro y oscuro; mismo lenguaje visual en toda la app.                                                    |
| RNF-12  | Idioma de la UI    | Textos de la interfaz en inglés y centralizados en `messages.ts`; el contenido de las notas puede estar en cualquier idioma.                         |
| RNF-13  | Calidad            | TypeScript estricto, ESLint, Prettier, rustfmt, clippy `-D warnings`, tests unitarios (476 TS, 102 Rust, 101 MCP) y hooks de pre-commit/pre-push.   |

---

## 12. Pendiente de verificar en la app real

Probado solo en el navegador de pruebas (WebKit con IPC simulado):

- Pestañas en la barra de macOS, posición de los botones de ventana, arrastre y doble clic para maximizar.
- Que `⌘W` llegue a la app y no cierre la ventana.
- Arrastrar notas al split con el mouse real en macOS, Windows y Linux.
- El select del MCP y el ancho mínimo de 620 px en Windows y Linux.
- Entrega del evento de cambios externos dentro de la app nativa (si falla, `⌘R` lo cubre).
- Buscar en la nota (`⌘F`): barra fija al hacer scroll, sin salto del texto al abrir/cerrar, coincidencias dentro de tablas, imágenes y enlaces en Live, y `⇧⌘F` para el filtro de notas.
- Sección Recent: orden tras abrir notas desde cada entrada, pista con títulos largos, notas borradas por MCP desaparecen al instante y estado colapsado tras reiniciar.
- Sección Pinned: fijar/quitar desde el menú y la palette, fijar por MCP aparece en ~1 s, y migración a v12 de una base existente.
