# TURN-124: Mis turnos del negocio

Implementación en `feat/customer-appointments`, sobre `d9d29ec` de TURN-123.
Se conservan TURN-119 y el commit temporal de TURN-118. No se integran ni
reescriben sus PR. La entrega futura es contra `dev`, después de resolver
las dependencias; este trabajo no crea commits, push ni PR.

## Recorrido de los datos

`/reservar/[slug]` conserva el perfil público y el formulario invitado.
`CustomerSessionProvider` crea una única instancia de `CustomerSessionStore`
para la cuenta y Mis turnos, con el QueryClient privado de TURN-123.
El catálogo público y la aplicación admin conservan sus proveedores.

Al restaurar o iniciar la sesión, Mis turnos solicita
`GET /api/v1/customer/businesses/{slug}/appointments` usando `requestPrivate`.
El BFF admite exclusivamente GET, reenvía cookies y parámetros, y fuerza
`Cache-Control: no-store` en éxitos y errores. La llamada cliente y el fetch
al backend también omiten la caché HTTP.

El DTO conserva el contrato de TURN-121: `data`, referencias con nombres/IDs
nulos, fechas con offset y `page.number/size/total_elements/total_pages`.
El adapter de `lib/customer-appointments/api.ts` produce props camelCase
para la tarjeta escrita por la usuaria, cuya estructura se conserva.
La zona IANA proviene del perfil del negocio y se pasa explícitamente a la
tarjeta; nunca se usa implícitamente la zona del navegador. Si el perfil
no está disponible, se conservan la fecha y hora local de cada timestamp
de TURN-121: el backend ya los serializa con el offset del negocio.
Mis turnos no depende de que las reservas públicas estén habilitadas.

## Paginación y estados

Se solicitan páginas desde cero, de 50 elementos, ordenadas por
`starts_at,desc`; el desempate `id ASC` corresponde al backend.
Se usan los totales del servidor y no se agregan filtros ni orden local.
Una página vacía con total positivo se distingue de la ausencia de turnos
y permite volver a la primera página. Se muestran carga, error recuperable,
reintento y ausencia de reservas propias. Se aclara la exclusión de invitados.

## Aislamiento y carreras

La clave incluye slug, ficha cliente, página, tamaño y orden. El QueryClient
pertenece a la instancia de sesión: TURN-123 cancela y vacía esa caché en cada
transición de autenticación, incluso al reingresar con la misma cuenta.
No se conserva una página previa como placeholder.

La señal de TanStack Query se combina con la señal de la sesión mediante
`requestPrivate`. El control de generación existente descarta resultados de
una sesión anterior aunque un transporte ignore la cancelación.
El listado se desmonta al dejar el estado autenticado y el límite con key
por slug descarta también observadores y paginación al cambiar de negocio.
Un 401 elimina la sesión compartida; un 403 conserva su significado de acceso
denegado. La comprobación de cuenta al recuperar foco sigue siendo la de
TURN-123; no se agrega sincronización instantánea entre pestañas.

## Alcance de las pruebas

Vitest cubre DTO/adapter, paginación, claves, parámetros, cancelación efectiva
y descarte tardío en cambios de sesión/cuenta/negocio. Las pruebas BFF cubren
cookies, query string, métodos permitidos y no-store en respuestas y fallos.
Playwright cubre los estados de aceptación y la tarjeta con nombres nulos,
cinco estados, navegador en Asia/Tokyo y negocio en Buenos Aires, incluyendo
el cruce de medianoche. Se ejecutan también regresiones de TURN-123,
reserva invitada y autenticación administrativa.

Estas pruebas usan respuestas simuladas de Google y backend. No constituyen
una verificación real contra Spring/PostgreSQL ni un login Google real.

## Resultados de verificación — 28/11/2026

- `npm run lint`: aprobado, incluida la repetición final.
- `npm run typecheck`: aprobado.
- `npm run test`: 340 pruebas aprobadas en 32 archivos.
- `npm run build`: aprobado.
- Playwright: 24 casos finales de TURN-124 aprobados, sin omisiones, en
  desktop 1440×900 y mobile 390×844 / 412×915.
- Las 84 regresiones de `customer-auth.spec.ts`, `public-booking.spec.ts`
  y `auth.spec.ts` pasaron en la corrida previa.
- Capturas de la tarjeta revisadas en los tres viewports.

La primera selección de 105 E2E tuvo 101 aprobados y cuatro fallos nuevos:
el escenario de error fallaba sólo la primera solicitud y admitía una
respuesta posterior exitosa antes de comprobar el error (tres viewports),
y hubo un timeout de recarga en desktop. Se corrigió el mock para mantener
el fallo hasta el reintento explícito y se esperó DOMContentLoaded en la
recarga, seguido de la comprobación de datos. La selección final de 24 casos,
incluida la prueba adicional de cambio de cuenta por refresh, pasó completa.
No se modificó código de aplicación para resolver esos fallos de prueba.

Vitest requirió ejecución fuera del sandbox por `spawn EPERM`; Playwright
y build también se ejecutaron con permisos para sus procesos locales.

## Revisión contra TURN-123

Base exacta: `d9d29ecf3a61bd4f5c9c0334f4fe04a61cea5603`, también HEAD
y cabecera local de `feat/customer-auth` al revisar. Se inspeccionan tanto el
diff versionado como los archivos nuevos sin seguimiento de TURN-124.
El parche preexistente de TURN-118 y el stash no forman parte de la entrega.

Hallazgo corregido: el perfil público puede devolver 403 cuando se deshabilitan
las reservas públicas, pero TURN-121 permite consultar los turnos propios de
un negocio activo. La dependencia de ese perfil para obtener la zona IANA
bloqueaba el listado. Ahora el listado se consulta independientemente y la
tarjeta conserva los valores locales de cada timestamp con offset cuando
no hay perfil. No se cambia su estructura visual. La regresión E2E cubre
perfil 403 con navegador en Tokio, negocio en Buenos Aires y medianoche.

Se verifica que cuenta y listado comparten una instancia, que el provider
privado no envuelve el catálogo invitado, que se conserva el manejo de 401
de TURN-123 y que el BFF agrega únicamente el GET exacto. No cambian
`CustomerSessionStore`, dependencias npm ni los archivos de dependencias
temporales, salvo la extensión propia del BFF requerida por TURN-124.

Verificación posterior a la corrección: 340 pruebas Vitest y 27 E2E de
TURN-124 aprobados; TypeScript, build y lint aprobados. La primera ejecución
de lint coincidió con la eliminación de `test-results` al iniciar Playwright
y terminó con ENOENT. La repetición después de los E2E pasó sin cambiar
reglas de ESLint. Las 84 regresiones anteriores no se repitieron en esta
revisión. Google y backend siguen simulados; no hay nuevo smoke real.
