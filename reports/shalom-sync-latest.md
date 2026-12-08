# 📦 Reporte Diario de Sincronización de Agencias Shalom

- **Fecha (Hora Perú):** martes, 8 de diciembre de 2026, 4:41:04 p. m.
- **Ejecución:** ✅ Producción (Base de datos actualizada)
- **Duración:** 9s
- **Estado:** 🔔 **CAMBIOS DETECTADOS Y APLICADOS**
- **Verificación Cruzada Oficial (`shalomcontrol.com`):** ⚠️ No disponible temporalmente (HTTP 401 Unauthorized) — se usó solo `api.shalom-api-peru.com`

## 📊 Resumen Ejecutivo

| Métrica | Cantidad |
|---|---:|
| 📡 Total registros devueltos por API Shalom | **572** |
| ✅ Agencias activas válidas como destino (`OS=1` y `destino=1`) | **509** |
| 🚫 Agencias SOLO ENVÍOS / No reciben destino (visibles 30d bloqueadas) | **0** |
| 🛑 Agencias cerradas/deshabilitadas (visibles 30d con aviso `YA NO EXISTE`) | **29** |
| 🧹 Registros internos / aeropuertos / `SOLO ENVÍOS` / `(POR DEFINIR)` / QA ocultos | **37** |
| ✨ Nuevas agencias agregadas | **0** |
| 🌟 Agencias reactivadas / recién habilitadas | **1** |
| 🏷️ Cambios de nombre / sucursal / nomenclatura | **2** |
| 🔤 Cambios de código / abreviatura | **0** |
| 📍 Cambios de dirección / mudanzas / saneamiento de texto | **0** |
| 🗺️ Cambios de ubicación (Depto / Prov / Ubigeo / GPS) | **0** |
| 🕐 Cambios de horario o teléfono | **0** |
| 🛑 Bajas reales detectadas (deshabilitadas o eliminadas) | **0** |
| 🧹 Depuración de QA / internos / aeropuertos / `(POR DEFINIR)` | **0** |
| 📦 Pedidos activos actualizados / limpiados | **0** |
| ⚠️ Alertas en pedidos activos | **0** |

## 🌟 2. Agencias Reactivadas / Recién Habilitadas (1)

| ID | Código | Nombre Actual | Nombre Anterior | Dirección |
|---:|---|---|---|---|
| 240 | `PRO.SJL` | LIMA / LIMA / SAN JUAN DE LURIGANCHO / SJL-AV.PROCERES | LIMA / LIMA / SAN JUAN DE LURIGANCHO / SJL-AV.PROCERES | AV. PRÓCERES DE LA INDEPENDENCIA NRO. 1295 - 1299 REFERENCIA: AL COSTADO DEL BANCO DE LA NACIÓN DE AV. LOS TUSILAGOS OESTE |

## 🏷️ 3. Cambios de Nombre / Sucursal / Nomenclatura (2)

| ID | Código | Nombre Anterior (BD) | Nombre Nuevo (API Shalom) |
|---:|---|---|---|
| 373 | `bcll` | ~~CALLAO / CALLAO / BELLAVISTA / BELLAVISTA CALLAO~~ | **CALLAO / CALLAO / BELLAVISTA / AV. FAUCETT BELLAVISTA** |
| 362 | `BSA` | ~~PIURA / SULLANA / BELLAVISTA / BELLAVISTA SULLANA~~ | **PIURA / SULLANA / BELLAVISTA / SULLANA BELLAVISTA** |

## 👀 Próximas Sedes en Preparación en API Shalom (`habilitado=false`) (8)

> Estas sedes existen en la API de Shalom pero aún tienen `habilitado: false`. En cuanto Shalom las habilite, el cron diario de las **5:00 AM** las activará automáticamente.

| ID | Código | Nombre | Dirección |
|---:|---|---|---|
| 733 | `CPNG` | LIMA / LIMA / LURIGANCHO / CARAPONGO | AV. 24 DE SETIEMBRE MZ. A SUB LT. 9-A2 ASOC. NUEVO HORIZONTE, REF. A MEDIA CDRA. DEL CENTRO COMERCIAL MANTARO, FRENTE AL GRIFO PETROAMERICA |
| 735 | `CSCANT` | LAMBAYEQUE / CHICLAYO / LA VICTORIA / CHOSICA DEL NORTE CO | MZ. 1 LOTE 1C-2 URB. LOTIZACION CHOSICA DEL NORTE, REF. A MEDIA CDRA. DE LA INTERSECCIÓN CON CALLE SAN MARTIN / A UNOS MTS. DE ALBORADA EVENTOS Y RECEPCIONES |
| 737 | `HCSMT` | LIMA / HUAURA / HUACHO / HUACHO SAN MARTÍN CO (POR DEFINIR) | PROLONGACION SAN MARTIN 1087, REF. AL FRENTE DE LA PAZULEA VICTOR RAUL HAYA DE LA TORRE |
| 739 | `PBA` | LAMBAYEQUE / CHICLAYO / PIMENTEL / PIMENTEL (POR DEFINIR) | CALLE . JUAN VELASCO ALVARADO N° 472 , PIMENTEL - CHICLAYO - LAMBAYEQUE. REFERENCIAS: INTERSECCIÓN CON LA CALLE CIRO ALEGRIA. / A UNAS CUADRAS DEL CENTRO DE SALUD "PIMENTEL". |
| 743 | `PLH` | JUNIN / HUANCAYO / HUANCAYO / PALIAN HUANCAYO (POR DEFINIR) | AV. PALIÁN MZ. G - LT. 22, REF: A DOS CDRAS. DEL COLEGIO ASUNCIÓN DE PALIÁN |
| 746 | `MCICA` | LA LIBERTAD / TRUJILLO / EL PORVENIR / AV MANCO INCA | CALLE MANCO INCA 0522 PP .JJ, REF. CRUCE CON AV. PUMACAHUA Y A 1 CDRA. DE SEDALIB |
| 751 | `AVJSGZ` | CALLAO / CALLAO / BELLAVISTA / AV. JOSÉ GALVEZ BELLAVISTA | AV. JOSE GALVEZ 1383 - BELLAVISTA, CALLAO - CALLAO, REF. A 2 CDRS. DE FARENET DEL ÓVALO LA PERLA |
| 752 | `CYHNA` | HUANUCO / HUANUCO / PILLCO MARCA / CAYHUAYNA | AV. PILCOMARCA N° 133- CAYHUAYNA- HUANUCO REFERENCIA: FRENTE AL GRIFO DELTA |

---
_Generado automáticamente por `scripts/sync-shalom.mjs` (Cron Diario 05:00 AM Hora Perú)._
