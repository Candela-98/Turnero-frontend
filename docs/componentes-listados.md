# Componentes para listados y filtros

Los componentes genéricos se exportan desde `@/components/ui`. No realizan consultas ni conocen DTOs o reglas de una pantalla.

| Componente | Contrato |
| --- | --- |
| `ResponsiveDialog` | `open`, `onOpenChange`, `trigger`, `title`, `description`, `closeLabel`, `closeDisabled`, `children`, `footer`. Radix gestiona foco, Escape y bloqueo del fondo. Desktop centrado, mobile panel inferior con scroll y safe area. |
| `FilterButton` | `count` y `label`, además de props de Button. Muestra el contador solo cuando es mayor que cero. Puede usarse como trigger del diálogo. |
| `FilterOptionGroup` | `label`, `value`, `options`, `onValueChange`. Selección única con radios nativos; cada instancia tiene un nombre independiente. `disabled` deshabilita el grupo. |
| `AppliedFilterChip` | `label`, `onRemove`, `removeLabel`. Pill removible con etiqueta accesible; no es un toggle. |
| `SearchInput` | `label` y props de Input, salvo `type`. Incluye lupa, label accesible e ID automático cuando no se proporciona uno. El debounce queda en la pantalla. |
| `ListToolbar` | `label`, `search` (props de SearchInput), `filterAction`, `appliedFilters`, `appliedFiltersLabel`. Compone buscador, acción y filtros activos. |
| `Pagination` | `page` desde cero, `pageCount`, `onPageChange`, `label`, `disabled`. Se oculta si hay menos de dos páginas. |

## Selección y búsqueda de opciones

`FilterOptionGroup` recibe opciones `{ value, label, pinned? }`. Usar `pinned: true` para que la opción de quitar el filtro permanezca visible durante una búsqueda. La búsqueda local se habilita con `searchThreshold`; el umbral cuenta solo las opciones no fijadas. `searchLabel` y `emptySearchMessage` permiten adaptar los textos.

El grupo admite `children` para mostrar carga o error antes de las opciones. La búsqueda es interna y se reinicia al desmontar el componente; usar una nueva `key` cuando una acción de limpiar también deba vaciarla.

## Ejemplo de composición

```tsx
<ListToolbar
  label="Filtros de profesionales"
  search={{ label: "Buscar profesionales", placeholder: "Buscar profesionales", value: search, onChange: event => setSearch(event.target.value) }}
  filterAction={<FilterButton count={activeCount} onClick={() => setOpen(true)} />}
  appliedFilters={specialty ? <AppliedFilterChip label={specialty} onRemove={() => setSpecialty("")} /> : null}
/>
```

Para usar `ResponsiveDialog`, colocar el botón en su prop `trigger` y manejar la apertura con `open` y `onOpenChange`. Mantener las selecciones provisionales en el componente de la pantalla, copiarlas desde los filtros aplicados al abrir y confirmar únicamente desde la acción Aplicar. El diálogo no impone cómo se guarda ni se limpia un formulario.

Las confirmaciones controladas pueden aportar `onCloseAutoFocus` a `ConfirmActionDialog` cuando la acción elimina su disparador del listado. Clientes restaura el foco al buscador tras un cambio de estado confirmado y al disparador al cancelar; así el cierre de Radix no intenta enfocar una fila desmontada.

## Componentes de Servicios

- `ServiceFiltersDialog`: compone los controles genéricos y mantiene las selecciones provisionales de estado/categoría, limpiar, cancelar y aplicar.
- `ServiceOfferingCard`: recibe un modelo `ServiceOffering`; muestra nombre, categoría, estado, duración y precio ARS. Se puede usar en otra vista que muestre servicios.
- `ServiceOfferingsList`: recibe servicios, total y paginación; no consulta la API.
- `ServicesPage`: conserva autenticación, consultas con TanStack Query, debounce, estados de resultados y reinicio de página al filtrar.

El encabezado `AdminPageHeader` y el shell `AdminAppShell` siguen compartidos desde `@/components/layouts`. Los estados reutilizan `EmptyState`, `InlineAlert` y `Skeleton`.

## Formulario de servicios (TURN-96)

- `ServiceOfferingEditor` recibe `trigger`, `id` opcional y `onSaved`. Sin ID abre alta; con ID consulta el detalle real. Usa `ResponsiveDialog`, confirmación de descarte y bloqueo de cierre durante el guardado.
- `ServiceOfferingForm` comparte campos y validaciones de alta/edición. Recibe negocio, servicio inicial opcional, categorías sugeridas y callbacks de guardar/cancelar. `footerTarget` opcional permite llevar sus acciones al footer fijo del diálogo; sin esa prop las renderiza dentro del formulario.
- `ConfirmDiscardDialog` presenta Seguir editando/Descartar con Radix AlertDialog.
- `FloatingAlert` flota por defecto abajo a la derecha en desktop, acompaña el scroll y respeta la navegación mobile. `placement="dialog"` coloca explícitamente el feedback en flujo dentro del footer de un diálogo. Los éxitos se cierran a los 6 segundos y admiten cierre manual; hover/foco pausan el temporizador.
- `AdminFormActions` reúne Guardar desktop/mobile y reserva automáticamente espacio para sus avisos, mediante `SaveActionFeedback`. Configuración, reglas de reserva y horarios lo usan sin copiar clases de posición. Los errores que requieren reintento permanecen visibles. `AdminPageSection withSaveAction` reserva el espacio inferior de los formularios.
- `ResponsiveDialog.closeDisabled` deshabilita la × y bloquea Escape/fondo; el formulario aporta además un bloqueo inmediato de doble envío.
- Los adapters de formulario, precio y errores están en `lib/service-offerings/form.ts`. El precio se edita en pesos y se convierte a centavos enteros.
- Las keys y el refresco de listado/categorías/detalle se centralizan en `lib/service-offerings/queries.ts`. Un fallo de refresco posterior a una escritura exitosa no repite la mutación.

La composición completa y los helpers de verificación están en `patrones-pantallas.md`.

## Estado de servicios (TURN-98)

- `ServicesWorkspace` centraliza avisos y reintento de lecturas del catálogo; `serviceNotices` define título y descripción específicos para crear, actualizar, desactivar, restaurar y eliminar, seleccionados mediante una clave tipada; el listado conserva su ancho completo.
- `ServiceStatusConfirmation` confirma Desactivar, Restaurar o Eliminar desde las tarjetas, bloquea doble envío y mantiene los errores en el diálogo para reintentar. Al cambiar de estado conserva búsqueda, filtros y página válida.
- `ConfirmActionDialog` comparte confirmación accesible con foco inicial en Cancelar, acción opcional de peligro, bloqueo durante envío y contenido de error. El propietario cierra al confirmar éxito; `ConfirmDiscardDialog` conserva su contrato como wrapper.
- `applyServiceStatus` actualiza detalle y resultados cacheados, excluye la fila de páginas cuyo estado ya no corresponde y cancela lecturas obsoletas antes de invalidar. La escritura no se repite al reintentar un refresco fallido.
- Restaurar usa PATCH exclusivamente con `status: "ACTIVE"`; Desactivar usa DELETE lógico. Eliminar solo está disponible para inactivos y usa DELETE `/{id}/catalog`: borrado lógico sin restauración desde la app. `applyServiceRemoval` quita resultados cacheados y el dato de edición antes del refresco. Las antiguas URLs de detalle redirigen al catálogo.

## Profesionales (TURN-77)

`StaffMembersPage` gestiona consulta por negocio, debounce y estados; `StaffMembersList` y `StaffMemberCard` solo presentan modelos de `lib/staff-members`. `StaffFiltersDialog` mantiene estado provisional hasta Aplicar, reutilizando los controles compartidos. El listado oculta resultados durante debounce y nuevas consultas, conserva el borrado de caché de sesión del proveedor de auth y propaga cancelación. `Avatar` muestra iniciales también ante errores de imagen. La base de lectura de TURN-77 se amplía con alta y edición en TURN-99; servicios, horarios y detalle operativo permanecen en sus tareas.


## Formulario de profesionales (TURN-99)

`StaffMemberEditor` compone `ResponsiveDialog`, carga de detalle y `ConfirmDiscardDialog`; `StaffMemberForm` comparte alta/edición, validación con foco, footer fijo y bloqueo inmediato de doble envío/cierre. Reutiliza `Input`, `Switch`, `SaveChangesButton` y `FloatingAlert`; no crea controles visuales alternativos. `lib/staff-members/form.ts` convierte valores, calcula PATCH y diferencia errores de campos y vinculación. La opción de vincular al usuario actual existe solo en alta; avatar y estado se conservan. El listado gestiona avisos de guardado e invalida sus consultas sin repetir la escritura cuando falla una lectura. Su tarjeta/listado reciben acciones por composición, sin consultar datos.

La fila de un profesional vinculado al usuario autenticado muestra **Vos**, comparando `user_id` con el ID de sesión, sin inferir identidad por nombre. En edición se identifica como **Tu perfil profesional**; el conflicto de alta indica buscar la etiqueta Vos.

El alta comprueba la vinculación mediante GET `staff-members/me`, con key por negocio/usuario, consulta fresca al abrir e invalidación tras guardar o recibir conflicto. La opción se bloquea durante carga/error y si ya existe un profesional (también inactivo o fuera del listado visible), indicando su nombre. Se puede crear sin vinculación mientras esa opción está bloqueada; el backend mantiene la restricción ante carreras.

## Servicios por profesional (TURN-78)

`StaffServicesEditor` abre un `ResponsiveDialog` controlado desde el listado, sin desmontarse cuando se refrescan las filas. `ResponsiveDialog.trigger` es opcional para permitir acciones externas; la pantalla devuelve el foco al botón o buscador. Primero carga asociaciones frescas y la primera página del catálogo. `StaffServicesForm` captura ese conjunto como baseline una sola vez; los refetches no reemplazan el borrador. `StaffServiceRow` es una selección múltiple con checkbox nativo, nombre/categoría/duración e indicación de inactivo.

El formulario comparte `SearchInput`, `FilterOptionGroup` para Catálogo/Seleccionados, `Pagination`, `SaveChangesButton`, estados/avisos y `ConfirmDiscardDialog`. Catálogo consulta solo activos, páginas de 20 y debounce de 300 ms; Seleccionados busca y pagina el borrador local, incluidos inactivos existentes. Guarda el conjunto completo de IDs únicos ordenados y compara conjuntos sin depender del orden. Quitar todos/Restablecer selección son acciones locales. Las mutaciones fallidas conservan el borrador; un fallo de refresco posterior a 204 reintenta solo lecturas. Los adapters y la cancelación/invalidation de asociaciones, profesionales y servicios afectados están en `lib/staff-members/services.ts` y `service-queries.ts`.

La fila distingue **Especialidad: …** (texto libre) de los servicios asignados. La acción muestra **Servicios (N)** o **Asignar servicios** si el contador es cero. `service_count` viene agregado en la respuesta del listado, sin peticiones por fila; incluye inactivos conservados y excluye eliminados. Si una versión anterior de la API no envía el contador, el adapter conserva `null` y la acción muestra Servicios, sin inferir cero. El editor abre Seleccionados si la lectura fresca contiene asignaciones y Catálogo si está vacía; un contador desactualizado no decide la vista inicial. Tras guardar se actualiza el contador cacheado antes del refresco.

Eliminar un servicio del catálogo cancela las lecturas pendientes del listado de profesionales y lo marca obsoleto, para recalcular sus contadores al volver a esa pantalla. Desactivar conserva el conteo porque la asociación inactiva sigue asignada.


## Horarios por profesional (TURN-79)

`ActionMenu` recibe un trigger y acciones con etiqueta/callback. Usa Radix DropdownMenu para flechas, Escape y foco; difiere la acción hasta cerrar el menú para abrir un diálogo sin conflictos. Profesionales mantiene Servicios visible y reúne Editar datos/Horarios en Más acciones. Los editores se controlan desde la pantalla, fuera de las filas que pueden desmontarse durante un refresco. `StaffMemberEditor` conserva su trigger en alta y admite `open`/`onOpenChange` para edición controlada.

`WeeklyDayRow` comparte la presentación pura de un día, switch, campos time y errores entre Configuración y Profesionales. Recibe etiquetas, IDs, valores y callbacks; no consulta datos ni impone reglas de negocio. `lib/weekly-hours.ts` centraliza días y nombres; cada dominio conserva sus adapters, validación y comparación de cambios.

`StaffHoursEditor` usa ResponsiveDialog, footer fijo, SaveChangesButton, ConfirmDiscardDialog y avisos compartidos. Consulta una semana fresca por negocio/profesional con AbortSignal; captura el baseline una sola vez y no reemplaza el borrador ante refetches. Horas ocultas de días no disponibles no cuentan como cambios; reactivar restaura el borrador. PUT envía siete días y normaliza horas no disponibles a null. La respuesta confirmada actualiza la caché y cierra con Horarios actualizados; si el 200 es inválido, la recuperación repite solo GET. El módulo `lib/staff-members/hours.ts` convierte el contrato de array directo a camelCase, valida y ordena la semana.

`WeeklyDayRow.hints` admite ayuda informativa junto a Inicio/Fin y por día, asociada mediante aria-describedby y separada de errores de validación. Profesionales consulta horarios del negocio por sesión con cancelación y lectura fresca al abrir; `staffHoursHints` explica límites de apertura/cierre, rangos sin intersección y días cerrados. Estos avisos no alteran el borrador ni bloquean el guardado. Si la comparación no puede cargarse, se ofrece reintento y se mantiene la edición; el backend sigue aplicando la disponibilidad efectiva.


## Detalle y estado de profesionales (TURN-101)

`StaffMemberDetailPage` consulta el DTO existente por negocio/ID con AbortSignal; comparte StaffMemberCard, estados, shell y avisos con el listado. `StaffStatusConfirmation` se reutiliza en ambas pantallas, compone ConfirmActionDialog y conserva conflictos/errores hasta resolverlos. DELETE desactiva; PATCH con solo status ACTIVE reactiva. El vínculo Vos es de identidad y persiste en inactivos.

`ActionMenu` admite acciones con href nativo para Ver detalle y estilo danger para Desactivar. No se abre el detalle como modal; mantiene URL navegable. `useStaffListNavigation` sincroniza filtros con los parámetros q/status/page usando replaceState y debounce, sin añadir historial por cada búsqueda. La página y el enlace de regreso comparten el parser de contexto; no aceptan URLs arbitrarias de retorno.

`applyStaffStatus` refleja únicamente escrituras confirmadas: cancela consultas viejas de listado/detalle/vínculo, cambia estado sin perder contadores y retira filas que dejan de cumplir el filtro. `refreshStaffMembers` vuelve a leer; un fallo posterior no repite la escritura. Servicios y horarios se conservan; agenda y disponibilidad demo no reciben invalidaciones ficticias.

`ConfirmActionDialog.confirmDisabled` permite impedir una acción que ya no corresponde sin bloquear Cancelar o Escape. Se usa ante un profesional inexistente; `pending` queda reservado para escrituras en curso. El borrador del buscador se sincroniza con cambios de q en la URL, sin borrarse por cambios independientes de estado/página durante el debounce.

La extensión de eliminación reutiliza `StaffStatusConfirmation` con `removing` y `ConfirmActionDialog`: solo ofrece Eliminar para INACTIVE y explica conservación del historial y ausencia de restauración. DELETE `/{id}/catalog` está habilitado en el BFF exclusivamente con ID numérico. `applyStaffRemoval` cancela lecturas viejas, retira detalle/horarios/servicios cacheados y libera `/me` antes de refrescar listados. El reintento posterior omite el detalle eliminado y nunca repite DELETE.

`StaffRemovalFeedbackProvider`, dentro del layout de Profesionales, transporta el resultado confirmado desde detalle al listado tras `router.replace`, conservando filtros sin introducir parámetros de éxito en la URL. La eliminación no borra la cuenta vinculada; el vínculo histórico se conserva en backend y deja de impedir un nuevo perfil operativo.

Los avisos de éxito de Profesionales centralizan su copy por acción en `staff-feedback.ts`, compartido por listado y detalle, siguiendo el catálogo de mensajes de Servicios. Cada acción incluye una descripción específica: horarios iniciales al crear, perfil actualizado, disponibilidad al reactivar, cambios de horario/servicios, cómo reactivar y conservación del historial al desactivar/eliminar. Evitan el texto genérico de guardado.

## Formulario de clientes (TURN-100)

`CustomerEditor` se controla desde `CustomersPage`, fuera del árbol de resultados. Compone `ResponsiveDialog`, carga fresca por negocio/cliente y `ConfirmDiscardDialog`. `CustomerForm` comparte alta y edición con baseline estable, `Input`, `Textarea`, foco de validación y footer fijo; bloquea doble envío/cierre y conserva borradores ante errores.

El alta requiere nombre/teléfono; email y notas son opcionales. Edición permite conservar un teléfono ausente en registros antiguos. Solo se envían campos editables y PATCH contiene los modificados. Los helpers de `lib/customers` adaptan snake_case, normalizan valores, cancelan lecturas obsoletas e invalidan listados/detalle. Los futuros selectores reales deben usar el prefijo por negocio del mismo dominio; la agenda demo no se conecta en esta tarea.

`customer-feedback.ts` centraliza títulos y descripciones de alta/edición. Escritura exitosa con refresco fallido muestra confirmación y advertencia con reintento de lecturas, sin repetir la mutación. La pantalla devuelve foco al disparador o al buscador si ya no existe la fila.

## Detalle y estado de clientes (TURN-102)

`CustomerDetailPage` usa el shell y CustomerCard existentes en `/clientes/[id]`, muestra contacto y notas internas y conserva q/status/page al regresar. Más acciones ofrece Ver detalle, Archivar/Restaurar y Bloquear/Desbloquear reservas públicas; Editar sigue visible. Archivo y bloqueo son independientes. El listado omite archivados por defecto; conserva ambos filtros en URL y pills.

`CustomerStatusConfirmation` comparte ConfirmActionDialog entre ambas pantallas. DELETE archiva y responde 204; PATCH status ACTIVE restaura. Bloquear/desbloquear envía solo flag y motivo cuando corresponde. La confirmación de bloqueo reutiliza Textarea con motivo obligatorio, foco de validación, límite de 500 caracteres y explicación de contactos compartidos; no usa las notas como motivo. Los errores permanecen en la confirmación; un 404 impide otra escritura sin bloquear Cancelar. `applyCustomerStatus` cancela lecturas obsoletas, conserva notas al actualizar el detalle cacheado y elimina filas incompatibles con el filtro. No fabrica un detalle a partir del resumen del listado; los prefijos por negocio invalidan también los futuros selectores reales.

`CustomersWorkspace`, en el layout de Clientes, comparte los avisos tipados de creación, edición y estado y el reintento de lecturas. Un error de refresco posterior no repite la mutación. El editor de TURN-100 espera la primera lectura fresca exitosa aun con el detalle ya activo en caché; un fallo inicial o reintento pendiente no monta el formulario vacío, y los refrescos posteriores no reemplazan el borrador.

La ficha agrega Reservas públicas y motivo interno privado; archivar/restaurar conserva ese estado. Los éxitos de las cuatro acciones usan el catálogo del dominio con título y descripción. El filtro de reservas públicas usa true/false/omisión, independiente de status ACTIVE/INACTIVE/ALL. Textarea admite ref para enfocar la validación sin copiar controles.

## Agenda de lectura (TURN-70)

`AgendaPage` mantiene consulta, negocio/zona y parámetros exclusivos de `/agenda`; `AgendaDateNav`, `AgendaFiltersDialog`, `AgendaResults` y `AgendaAppointmentCard` presentan navegación, filtros provisionales y resultados. `lib/appointments` concentra DTO, adapter, fechas, lectura de todas las páginas y keys por negocio/zona/día/filtros. No presentar días parciales ni datos de una selección anterior mientras carga otra. Profesionales reutiliza el catálogo completo paginado, incluye inactivos y suma referencias históricas de los resultados. La grilla agrupa todos los turnos de cada hora por profesional, amplía el eje y contiene su propio scroll horizontal; mobile conserva orden cronológico. Diferenciar loading, vacío, sin coincidencias, denegado y error recuperable. No cerrar una sesión válida ante 403; 401 usa recuperación de auth.

### Grilla temporal de agenda — mejora aprobada por el usuario

Escala continua con divisiones según `slot_interval_minutes` de `GET /booking-settings` (15, 30, 45 o 60), y altura proporcional a duración, cabeceras profesionales sticky y eje horario sticky dentro de una región con scroll y foco. Profesionales ordenados alfabéticamente; condición Inactivo/Eliminado/No disponible desde lectura explícita, sin inferir eliminación por ausencia en catálogo. Fecha completa y Hoy; reloj reactivo por minuto en la zona del negocio y marcador solo en el día actual. Tarjeta desktop compacta sin profesional redundante; mobile conserva profesional y condición. Solapamientos en carriles laterales; intervalos adyacentes reutilizan carril. La escala usa instantes para respetar duración real durante DST, con etiquetas de offset cuando se repiten horas. En turnos breves o textos largos, el contenido tiene scroll y foco, más descripción accesible completa.

La agenda consulta el intervalo con key aislada por negocio, cancelación y lectura fresca al volver/foco. No presenta una grilla provisional de 30 minutos durante carga o error; ofrece reintento. Configuración comparte los valores permitidos y publica en caché el intervalo confirmado por el servidor, cancelando lecturas anteriores. El intervalo solo cambia las marcas y límites del eje: nunca redondea ni mueve turnos o altera la escala por minuto.

La grilla consulta la semana de `GET /business-hours` y elige el día de la fecha seleccionada en la zona del negocio. Incluye un intervalo configurado antes de abrir y después de cerrar, alineando límites a las marcas de la grilla. El gris se extiende hasta el borde inferior, incluida la etiqueta del límite final. Fuera del horario usa fondo gris y texto explicativo; conserva los turnos históricos fuera del rango y el marcador actual. Un día cerrado con historial se grisa por completo, sin inventar una ventana de apertura. Mobile mantiene su lista y muestra el horario o cierre del día. La consulta tiene cancelación, aislamiento por negocio, reintento y actualización de caché tras guardar los horarios confirmados.

La posición inicial de la grilla desktop al cargar una selección es la apertura del día (09:00 si abre a las 9). El margen gris anterior permanece disponible mediante scroll hacia arriba. Se conservan las cabeceras fijas y no se fuerza de nuevo la posición al actualizar el reloj. Días cerrados con historial comienzan al inicio del rango obtenido; la lista mobile mantiene su orden.

El botón «Hoy» de Agenda usa `subtle` con texto primary y `aria-current="date"` cuando la fecha seleccionada coincide con la fecha actual del negocio; permanece habilitado y conserva su nombre. En otras fechas usa `outline` sin aria-current. El badge junto a la fecha se conserva; el estado también responde a anterior/siguiente y al selector de fecha.

### Agenda mobile — lectura compacta (2026-10-24)

Usar AdminPageHeader con compactOnMobile para conservar el título y omitir eyebrow/descripción en mobile sin alterar desktop. La barra de contexto de Agenda combina fecha corta visible (nombre accesible completo y año en selector), anterior/siguiente/Hoy, Filtros con contador y chips aplicados en una sola fila desplazable, y horario del negocio. Permanece sticky bajo el header del shell usando la variable compartida --admin-mobile-header-height; no agregar otro shell ni duplicar controles o consultas. Header del shell: «Agenda del negocio», independiente del día consultado.

La lista cronológica agrupa inicios simultáneos por instante con secciones y encabezados horarios. Horas locales repetidas en DST se mantienen en grupos distintos con offset. Conservar rango completo y cruce de medianoche en cada tarjeta, nombres completos, servicio, profesional con icono y condición histórica. Reducir padding/espaciado sin ocultar información ni targets de navegación/filtros; marcador Ahora queda entre grupos. Desktop mantiene grilla temporal y navegación existentes. Verificar sticky al scrollear, filtros/teclado/axe, textos largos y último turno sobre navegación inferior.

### Agenda mobile — profesionales directos (2026-10-24)

El título de Agenda permanece accesible y se oculta visualmente solo en mobile. Navegación en una fila con fecha abreviada sobre input date nativo accesible (año en selector y descripción completa), anterior/siguiente e «Ir a hoy»; este último cambia a «Hoy» resaltado si corresponde a la fecha del negocio. Mantener una sola instancia de cada control según viewport.

Segunda fila de profesionales con selección única nativa: Todos y catálogo completo paginado; un toque navega con el profesional, sin aplicar en otro diálogo. Catálogos grandes ofrecen búsqueda en ResponsiveDialog con selección inmediata. Identificar inactivos/eliminados/no disponibles y conservar referencias históricas de consultas del negocio en la caché de sesión, sin mezclar negocios. Todos elimina solo profesional y conserva estado/fecha. No repetir pill profesional ni Limpiar filtros en mobile. Estado tiene su propio diálogo provisional, contador y etiqueta aplicada; Limpiar de ese diálogo solo restablece estado.

Barra sticky con fecha, profesionales y acceso al estado. Horario del negocio queda fuera de la barra. «Ahora» aparece solo en Hoy con resultados y desplaza/focaliza el marcador por debajo de la barra, respetando movimiento reducido. Las tarjetas mobile siempre muestran icono, profesional y servicio en una fila que admite salto de línea, incluyendo el profesional seleccionado y su condición histórica. Desktop conserva la grilla y ofrece controles directos de profesional y estado; el texto Ir a hoy/Hoy es consistente en ambos tamaños.

### Señales de desplazamiento en profesionales (2026-10-25)

La fila mobile muestra degradados decorativos de 16 px solo donde hay opciones ocultas: derecha al inicio, ambos en el medio e izquierda al final. Si todo entra, no muestra ninguno. Recalcular ante scroll, cambios de catálogo, fuentes o ancho del contenedor; los degradados no capturan puntero ni afectan teclado/swipe. La selección se revela moviendo solo la fila, con margen para no quedar cubierta por los degradados. Recalcular al cambiar valor/catálogo y al variar dimensiones, incluyendo URL, recarga, búsqueda y carga tardía. No reiniciar el desplazamiento manual en actualizaciones del reloj. Si un nombre excepcional supera el ancho útil de la fila, alinear su inicio sin forzar el ancho o scroll de la página; la búsqueda mantiene disponible el nombre completo.

### Profesional y servicio en la tarjeta mobile (2026-10-25)

Cada tarjeta mantiene horario, estado y cliente destacado; debajo muestra el icono UserRound, el nombre del profesional con peso medio, su condición histórica cuando corresponde, un separador y el servicio en texto secundario. Es una sola fila de texto con salto natural, nombres completos y sin truncado ni ancho fijo. Mismo comportamiento en Todos y con profesional filtrado. La descripción accesible conserva todos los datos. Se retira el contexto externo «Turnos de {nombre}» y su acceso para revelar la opción; el contexto vive en cada tarjeta. La selección del profesional, degradados y revelado al cambiar de opción se mantienen, sin reiniciar el scroll manual posterior. Desktop conserva grilla y lectura por columna, con horario/estado sticky dentro de cada tarjeta desplazable.

En los selectores de profesionales de Agenda, Todos permanece primero, seguido por activos, inactivos, eliminados y no disponibles, en ese orden. Cada grupo se ordena alfabéticamente en español con ID como desempate. Se mantienen las referencias históricas y la selección existente; no cambiar el orden de los turnos ni de las columnas desktop.

### Agenda desktop compacta (2026-10-25)

AdminPageHeader admite compact: conserva título y descripción accesible, omite eyebrow y descripción visual y reduce margen/tamaño de título. Es opt-in de Agenda. Fecha legible, anterior/siguiente, date nativo e Ir a hoy/Hoy comparten fila con wrap en anchos intermedios. Debajo, profesional abre un Popover accesible con catálogo completo, búsqueda y selección inmediata; estado usa Select nativo de cinco estados más Todos, también inmediato. Ambos mantienen URL, fecha y el otro filtro; pills y Limpiar permiten deshacer. No hay diálogo general de Filtros en desktop. Errores del catálogo mantienen agenda y reintento.

Leyenda compacta de horario y muestra gris decorativa con texto Fuera de horario. Grilla comienza más arriba y conserva desplazamiento interno, cabeceras sticky y eje horario fijo. Tarjetas desktop siguen sin repetir profesional (lo aporta la columna); las tarjetas no tienen scroll interior. En turnos de menos de 30 minutos, horario/estado y cliente/servicio se muestran en dos filas compactas. Un tooltip accesible al hover y foco conserva datos completos; no abre un detalle de turno. Mobile mantiene filas y filtros aprobados.

En tarjetas desktop, el cliente ocupa una sola línea con puntos suspensivos para reservar espacio al servicio. Se conserva el texto completo en el DOM, la descripción accesible y el tooltip disponible al hover o foco. El profesional lo aporta la columna. Mobile mantiene el cliente completo con salto de línea.

### TURN-73 — Detalle real de turno (2026-11-12)

Las tarjetas de agenda son enlaces accesibles a `?appointment=ID`, preservan fecha y filtros y abren un drawer desktop/pantalla completa mobile con `ResponsiveDialog` opt-in. La consulta por ID usa BFF, señal de cancelación y clave aislada `appointment-detail` por negocio e ID; no consulta entidades relacionadas por separado ni reutiliza datos de lista como detalle fresco. Se muestran datos enriquecidos, estados históricos, duración/precio del turno, origen y notas. No incluye acciones de escritura. Soporta recarga, Atrás/Adelante, cierre por Escape y restauración de foco a la tarjeta visible. ID inválido y 404 se muestran como inexistente, 403 conserva sesión y errores recuperables ofrecen reintento.

### Agenda después de guardar (TURN-74)

`AgendaPage` conserva los resultados mientras actualiza el mismo día. Al recibir los datos de destino, `showSavedCard` ubica la tarjeta visible por ID entre la grilla y la lista, devuelve el foco al enlace y resalta el turno. La navegación manual descarta el posicionamiento pendiente.

Montar la confirmación de descarte dentro de `ResponsiveDialog` para que el toque sobre «Seguir editando» pertenezca al panel. El portal de Radix conserva la superposición visual. Al guardar, retirar de la caché únicamente el detalle del turno editado. El resumen de la respuesta no contiene el detalle enriquecido.

### Cambios de estado desde el detalle de Agenda (TURN-75)

`AppointmentActions` toma las opciones de `actionsByStatus`. La primera es la principal. `ActionMenu` agrupa las secundarias y `ConfirmActionDialog` pide autorización para cerrar el turno. El detalle mantiene el resultado de la escritura en un `FloatingAlert` con `placement="dialog"` aunque falle la lectura posterior. Reintentar el detalle repite únicamente la lectura.
