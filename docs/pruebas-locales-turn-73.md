# Prueba local TURN-73

Con backend y frontend locales en ejecución y sesión de administrador activa, abrir `/agenda`, elegir un día con turnos y seleccionar uno. Verificar panel lateral en desktop y pantalla completa mobile, con estado, cliente, profesional, servicio, fecha/hora, duración, precio, origen y notas. El precio y la duración pertenecen al turno. No hay acciones demo de edición ni transición.

Conservar fecha/filtros al cerrar; probar Escape, clic fuera, Atrás/Adelante, recarga y abrir una URL `?date=AAAA-MM-DD&appointment=ID` en una pestaña nueva. Revisar foco al volver, nombres y notas largas, cruce de medianoche, referencias históricas e IDs inexistentes. Comprobar teclado y que el contenido final sea desplazable. En 401 debe recuperarse la sesión; 403 conserva la sesión y error de red ofrece reintento.

Revisar en 1440×900, 390×844 y 412×915. La QA automática usa datos simulados y no modifica la DB local.
