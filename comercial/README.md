# AppValúo · Planes comerciales en revisión

Esta entrega agrega una página de planes al portal y un laboratorio comercial local. No cobra, no modifica cuentas existentes ni conecta bases de producción. El catálogo reproduce la propuesta del 24 de diciembre de 2026.

## Abrir la vista

Abrir `/planes/` desde el portal. La página es estática, adaptable y muestra los nueve productos, paquetes, membresías y beneficios. Los importes están expresados en MXN. El tratamiento del IVA y la vigencia de los paquetes requieren aprobación comercial.

## Probar el laboratorio

Requiere Node.js 24 o posterior por `node:sqlite`.

```sh
node comercial/servidor-sandbox.mjs
node --test tests/comercial.test.mjs
```

Abrir la dirección local indicada por el servidor, normalmente `http://127.0.0.1:4174/sandbox`. El proceso imprime dos tokens aleatorios de sesión, uno para cliente y otro para administrador. Introducirlos en sus respectivos campos. Los tokens se generan de nuevo al reiniciar y no se guardan. El servidor escucha solo en 127.0.0.1. Por defecto la base está en memoria. Para conservar datos de prueba se puede definir SANDBOX_DB con una ruta local. No usar datos ni credenciales reales.

Crear una orden con el token de cliente, simular su pago con el token de administrador y consultar el estado. Es posible probar consumo por folio, cambios de tarifa y ventas simuladas. Las rutas de simulación no deben publicarse ni conectarse a producción.

## Alcance del libro comercial

El laboratorio guarda órdenes con una copia del precio comprado, saldos separados, períodos y movimientos de auditoría. Las transacciones SQLite hacen idempotentes las órdenes, la confirmación y el consumo por folio. Las compras de servicio conceden 30 días de Mapa desde la confirmación. Los beneficios incluidos se superponen sin sumar días. El acceso conserva la fecha más favorable. Los paquetes conceden el beneficio una sola vez al comprarse.

El Mapa mensual tiene 30 días y el anual 12 meses. Las membresías pagadas de Mapa extienden el período pagado vigente. Para Control, una nueva compra se programa después del período pagado existente, incluso si cambia de plan. Esta política de cambio de plan es una propuesta del laboratorio y necesita aprobación. Se simula el límite de trámites activos. El valor de usuarios se registra como límite, pero aún no existe administración de equipos en el laboratorio.

## Integración pendiente antes de producción

El laboratorio no sustituye la autenticación de las apps. No hay pasarela real, verificación de webhooks, facturación fiscal, reembolsos ni migración de saldos existentes. El catálogo visible es una propuesta estática y los cambios del sandbox no se publican en el portal. La integración real requiere una fuente central de precios y derechos, base transaccional compartida y adaptadores autenticados para cada aplicación.

1. Confirmar IVA, vigencia de paquetes, condiciones de reemisión, devoluciones, renovación automática y política de cambios de plan.
2. Definir un identificador común de cliente y organización. Verificar la propiedad del expediente en cada aplicación. Conservar autorizaciones y excepciones vigentes.
3. Implementar persistencia de producción con control de concurrencia y auditoría. Usar transacciones al confirmar pagos, reservar y consumir servicios y asignar usuarios.
4. Integrar la pasarela existente mediante notificaciones firmadas, conciliación del importe y moneda, idempotencia y estados de devolución. No confiar en precios ni identificadores de usuario enviados por el navegador.
5. En Opinión y Captura, reservar saldo al emitir un PDF autorizado, confirmar el consumo al completar y liberar la reserva si falla. La consulta de un PDF ya pagado no consume saldo.
6. En Mapa, validar derechos vigentes en el servidor para cada recurso reservado. No exponer descargas de planos privados. Conservar excepciones existentes.
7. En Control, aplicar límites por organización y usuarios desde el servidor. Permitir consultar y cerrar trámites existentes al vencer el plan.
8. Propiedades mantiene publicación gratuita. Escrituración, IA Visión, Croquis IA CAD y Agente Catastral siguen en cotización hasta definir precios.
9. Conectar el panel administrativo a un rol autenticado y registrar cambios de precio, vigencias y excepciones. Probar con cuentas ficticias en un entorno aislado.
10. Revisar el flujo móvil y los cambios de cada repositorio antes de publicar. Revertir el cambio de aplicación si falla la integración. Las migraciones deben ser aditivas y conservar los datos existentes.

## Verificación y reversión

Las pruebas locales cubren catálogo, idempotencia, acceso incluido, renovación, aislamiento de saldos, límites y conservación de precios. La página no inicia pagos. Para retirar esta propuesta basta revertir el cambio del portal. No hay migraciones ni cambios en bases productivas.
