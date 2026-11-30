# 📦 Reporte Diario de Sincronización de Agencias Shalom

- **Fecha (Hora Perú):** lunes, 30 de noviembre de 2026, 6:04:14 p. m.
- **Ejecución:** ✅ Producción (Base de datos actualizada)
- **Duración:** 8.2s
- **Estado:** 🔔 **CAMBIOS DETECTADOS Y APLICADOS**
- **Verificación Cruzada Oficial (`shalomcontrol.com`):** ⚠️ No disponible temporalmente (HTTP 401 Unauthorized) — se usó solo `api.shalom-api-peru.com`

## 📊 Resumen Ejecutivo

| Métrica | Cantidad |
|---|---:|
| 📡 Total registros devueltos por API Shalom | **572** |
| ✅ Agencias activas válidas como destino (`OS=1` y `destino=1`) | **504** |
| 🚫 Agencias SOLO ENVÍOS / No reciben destino (visibles 30d bloqueadas) | **0** |
| 🛑 Agencias cerradas/deshabilitadas (visibles 30d con aviso `YA NO EXISTE`) | **30** |
| 🧹 Registros internos / aeropuertos / `SOLO ENVÍOS` / `(POR DEFINIR)` / QA ocultos | **41** |
| ✨ Nuevas agencias agregadas | **0** |
| 🌟 Agencias reactivadas / recién habilitadas | **0** |
| 🏷️ Cambios de nombre / sucursal / nomenclatura | **0** |
| 🔤 Cambios de código / abreviatura | **0** |
| 📍 Cambios de dirección / mudanzas / saneamiento de texto | **2** |
| 🗺️ Cambios de ubicación (Depto / Prov / Ubigeo / GPS) | **2** |
| 🕐 Cambios de horario o teléfono | **0** |
| 🛑 Bajas reales detectadas (deshabilitadas o eliminadas) | **0** |
| 🧹 Depuración de QA / internos / aeropuertos / `(POR DEFINIR)` | **0** |
| 📦 Pedidos activos actualizados / limpiados | **0** |
| ⚠️ Alertas en pedidos activos | **0** |

## 📍 5. Cambios de Dirección / Saneamiento (2)

| ID | Código | Agencia | Dirección Anterior | Dirección Nueva |
|---:|---|---|---|---|
| 251 | `PACAN` | LA LIBERTAD / CHEPEN / PACANGA / PACANGUILLA | CARRETERA PANAMERICANA # 835 - URB. PACANGUILLA - DISTRITO PACANGA, REFERENCIA: EN LA MISMA PANAMERICANA | CARRETERA PANAMERICANA N.° 1049 URB. PACANGUILLA. REF. A UNA CDRA. DEL ESTABLECIMIENTO DE SALUD PACANGUILLA. |
| 594 | `AVJSQNS` | LORETO / MAYNAS / IQUITOS SAN JUAN BAUTISTA / AV JOSE A. QUIÑONES | AV. JOSÉ ABELARDO QUIÑONES # 2475 SAN JUAN BAUTISTA - MAYNAS - LORETO, REF. FRENTE A LA UNIVERSIDAD CIENTÍFICA DEL PERÚ (UCP) | CALLE MIRAFLORES 3, AP COMUNIDAD CAMP. REF. CALLE MIRAFLORES CON AV. JOSÉ ABELARDO QUIÑONES AL COSTADO DE LA DISCOTECA KALI. |

## 🗺️ 6. Cambios de Ubicación / Ubigeo / Coordenadas (2)

| ID | Código | Agencia | Detalle del Cambio |
|---:|---|---|---|
| 251 | `PACAN` | LA LIBERTAD / CHEPEN / PACANGA / PACANGUILLA | GPS: (-7.154513, -79.446302) → (-7.1531574014463, -79.448057617721) |
| 594 | `AVJSQNS` | LORETO / MAYNAS / IQUITOS SAN JUAN BAUTISTA / AV JOSE A. QUIÑONES | GPS: (-3.7704160308984, -73.281970858895) → (-3.7747947550776, -73.287303987268) |

## 👀 Próximas Sedes en Preparación en API Shalom (`habilitado=false`) (12)

> Estas sedes existen en la API de Shalom pero aún tienen `habilitado: false`. En cuanto Shalom las habilite, el cron diario de las **5:00 AM** las activará automáticamente.

| ID | Código | Nombre | Dirección |
|---:|---|---|---|
| 728 | `AVFRL` | LIMA / LIMA / SANTA ANITA / AV EL FERROCARRIL STA ANITA | AV. EL FERROCARRIL 530 COOPERATIVA. LOS CHANCAS DE ANDAHUAYLAS MZ. F1 LT. 06, REF. CRUCE CON AV. RUISEÑORES |
| 733 | `CPNG` | LIMA / LIMA / LURIGANCHO / CARAPONGO - LURIGANCHO (POR DEFINIR) | AV. 24 DE SETIEMBRE MZ. A SUB LT. 9-A2 ASOC. NUEVO HORIZONTE, REF. A MEDIA CDRA. DEL CENTRO COMERCIAL MANTARO, FRENTE AL GRIFO PETROAMERICA |
| 735 | `CSCANT` | LAMBAYEQUE / CHICLAYO / LA VICTORIA / CHOSICA DEL NORTE CO | MZ. 1 LOTE 1C-2 URB. LOTIZACION CHOSICA DEL NORTE, REF. A MEDIA CDRA. DE LA INTERSECCIÓN CON CALLE SAN MARTIN / A UNOS MTS. DE ALBORADA EVENTOS Y RECEPCIONES |
| 737 | `HCSMT` | LIMA / HUAURA / HUACHO / HUACHO SAN MARTÍN CO (POR DEFINIR) | PROLONGACION SAN MARTIN 1087, REF. AL FRENTE DE LA PAZULEA VICTOR RAUL HAYA DE LA TORRE |
| 739 | `PBA` | LAMBAYEQUE / CHICLAYO / PIMENTEL / PIMENTEL (POR DEFINIR) | CALLE . JUAN VELASCO ALVARADO N° 472 , PIMENTEL - CHICLAYO - LAMBAYEQUE. REFERENCIAS: INTERSECCIÓN CON LA CALLE CIRO ALEGRIA. / A UNAS CUADRAS DEL CENTRO DE SALUD "PIMENTEL". |
| 741 | `CLSY` | CUSCO / CUSCO / CUSCO / COLLASUYO (POR DEFINIR) | URB. UCCHULLO O. 12 A, REF. POR DEFINIR |
| 743 | `PLH` | JUNIN / HUANCAYO / HUANCAYO / PALIAN HUANCAYO (POR DEFINIR) | AV. PALIÁN MZ. G - LT. 22, REF: A DOS CDRAS. DEL COLEGIO ASUNCIÓN DE PALIÁN |
| 745 | `MOCHMI` | LAMBAYEQUE / LAMBAYEQUE / MOCHUMI / MOCHUMI | CALLE SAN MARTIN N°448, REF. ALTURA DE LA COMISARIA DE MOCHUMI |
| 746 | `MCICA` | LA LIBERTAD / TRUJILLO / EL PORVENIR / AV MANCO INCA | CALLE MANCO INCA 0522 PP .JJ, REF. CRUCE CON AV. PUMACAHUA Y A 1 CDRA. DE SEDALIB |
| 747 | `HRZPRA` | ANCASH / HUARAZ / INDEPENDENCIA / HUARAZ PALMIRA (POR DEFINIR) | AV. CENTENARIO N°2371 – BARRIO PALMIRA, REF. AL COSTADO DE VENTA DE COMIDAS PLAZA NORTE |
| 751 | `AVJSGZ` | CALLAO / CALLAO / BELLAVISTA / AV. JOSÉ GALVEZ BELLAVISTA (POR DEFINIR) | AV. JOSE GALVEZ 1383 - BELLAVISTA, CALLAO - CALLAO, REF. A 2 CDRS. DE FARENET DEL ÓVALO LA PERLA |
| 752 | `CYHNA` | HUANUCO / HUANUCO / PILLCO MARCA / CAYHUAYNA | AV. PILCOMARCA N° 133- CAYHUAYNA- HUANUCO REFERENCIA: FRENTE AL GRIFO DELTA |

---
_Generado automáticamente por `scripts/sync-shalom.mjs` (Cron Diario 05:00 AM Hora Perú)._
