# CLAUDE.md — PC Guardian

Herramienta de diagnóstico local para Windows 10/11. Flask en backend, SPA vanilla en frontend.

## Stack

- **Backend:** Python + Flask (puerto 8765), un archivo por módulo en `analyzer/`
- **Frontend:** HTML/CSS/JS vanilla — sidebar colapsable + overview + vista de módulo individual
- **Dependencias:** `Flask`, `psutil`, `waitress` (servidor), `winreg` (stdlib), `wmi` (opcional, para temperaturas GPU; no está en `requirements.txt`); `pytest` para desarrollo
- **Persistencia:** SQLite — `history.db` (escaneos), `perf_history.db` (snapshots de rendimiento), `benchmark.db` (resultados del benchmark)

## Estructura

```
app.py                      Rutas Flask + thread perf recorder (cada 5 min)
analyzer/
  _recycle.py               Envío de archivos a la Papelera (SHFileOperationW)
  changelog.py              Registro de cambios en SQLite (changes.db) y deshacer
  _shell.py                 Capa única de subprocess: CREATE_NO_WINDOW, decodificación
                            utf-8/oem/cp1252/latin-1, PowerShell vía -EncodedCommand,
                            timeouts sin excepciones, is_admin/relaunch_as_admin
  _text.py                  Heurística compartida de nombres generados al azar
                            (entropía + proporción de vocales, umbrales calibrados)
  _version.py               Versión de la app (fuente única) y generador de
                            version_info.txt para los metadatos del EXE
  _storage.py               Ubicación de las bases de datos (%LOCALAPPDATA%\PCGuardian)
                            y migración desde la ubicación antigua
  hardware.py               CPU, RAM, disco — psutil
  startup.py                Claves Run del registro — winreg; incluye fix_hive/fix_key/fix_name
  security.py               Procesos sospechosos: ruta + firma Authenticode
  signatures.py             Get-AuthenticodeSignature por lotes, con caché
  hardening.py              BitLocker, Secure Boot, TPM, Defender, ransomware, UAC,
                            SmartScreen y puntos de restauración
  restore.py                Crear punto de restauración y consultar su estado
  drivers.py                WMI Win32_PnPSignedDriver + winreg Uninstall
  protection.py             Antivirus (CIM) + Firewall (netsh), paralelo
  network.py                Puertos abiertos (psutil) + archivo hosts
  maintenance.py            SMART (Get-PhysicalDisk) + uptime + schtasks, paralelo
  updates.py                winget list --upgrade-available
  wupdates.py               Windows Update COM API
  connectivity.py           Ping, DNS, HTTP, gateway, test de velocidad (Cloudflare 10 MB)
  energy.py                 Plan de energía (powercfg), batería, temps (WMI/OHM)
  privacy.py                Telemetría (registro), permisos cam/mic/ubicación, temporales, eventos
  performance.py            Snapshot CPU/RAM/disco/GPU para el monitor en tiempo real
  inventory.py              CPU, GPU, RAM slot a slot, placa base y BIOS via WMI
  services.py               Servicios automáticos en ejecución, rutas sospechosas
  wifi.py                   netsh wlan show networks — redes cercanas, canal, colisiones
  certs.py                  Certificados del almacén de Windows caducados/próximos
  connections.py            TCP establecido hacia el exterior — psutil + resolución DNS
  processes.py              Top 15 procesos por CPU+RAM — kill on demand
  software.py               Inventario programas instalados vía winreg — uninstall vía winget
  dns.py                    Servidores DNS por interfaz, DoH, cambiar DNS (netsh)
  firewall_rules.py         Reglas no estándar habilitadas — PowerShell Get-NetFirewallRule
  _smbios.py                Parser de la tabla SMBIOS/DMI del firmware
                            (GetSystemFirmwareTable, sin drivers ni privilegios)
  boot.py                   Rendimiento del arranque: tiempos del evento 100 y culpables
                            de los eventos 101-106 (el canal exige elevación)
  bios.py                   Configuración efectiva de BIOS/UEFI: XMP, canales de RAM,
                            núcleos habilitados, slots PCIe, modo de arranque
  defaults.py               Aplicaciones predeterminadas por tipo de archivo y protocolo
                            (solo lectura: UserChoice va firmado con un hash no documentado;
                            la acción abre ms-settings:defaultapps)
  quickfix.py               Acciones rápidas: plan energía, deshabilitar startup, telemetría
  history.py                Historial de escaneos en SQLite (save/list/delete)
  perf_history.py           Snapshots de rendimiento en SQLite — record/get_history
  benchmark.py              CPU (criba de primos) + disco R/W, historial en SQLite
  diskmap.py                Tamaño de carpetas para el treemap
  duplicates.py             Archivos duplicados por hash
  notifications.py          Escaneo silencioso al arrancar + toast (solo si algo empeora)
  watch.py                  Vigila inicio, servicios automáticos y tareas programadas, y
                            compara cada escaneo silencioso con el anterior (watch.db)
tests/test_parsers.py       Tests de parsers y heurísticas contra salidas fijadas
tests/test_reversibles.py   Tests de Papelera, inicio reversible, registro y deshacer
tests/test_seguridad.py     Tests de la protección de la API y de las operaciones de escritura
tests/test_watch.py         Tests de la vigilancia de cambios y del aviso
templates/index.html        SPA: sidebar + topbar + content-area + secciones history/perf-history
static/css/style.css        Dark theme + light theme; sin frameworks CSS externos
static/js/*.js              Vanilla JS en scripts clásicos con ámbito global común, cargados
                            en el orden de index.html: core (apiFetch, tema), navigation,
                            scan, modules, monitor (incluye escHtml/jsAttr), insights,
                            manage, records, tools, system
static/fonts/               Inter variable en local (licencia OFL)
tests/js/                   Tests del frontend con `node --test`, sin dependencias
compilar.py                 Genera el EXE; lo usan COMPILAR_EXE.bat y Actions
.github/workflows/          tests.yml (pytest y node) y exe.yml (compila, prueba y publica)
por_implementar.md          Backlog con estado actualizado (✓ = implementado)
```

## API endpoints

| Método | Ruta | Descripción |
|--------|------|-------------|
| GET | `/api/scan/hardware` | CPU, RAM, disco |
| GET | `/api/scan/startup` | Programas de inicio |
| GET | `/api/scan/security` | Procesos y anomalías |
| GET | `/api/scan/drivers` | Controladores y software |
| GET | `/api/scan/protection` | Antivirus y firewall |
| GET | `/api/scan/network` | Puertos y archivo hosts |
| GET | `/api/scan/maintenance` | Disco SMART, uptime, tareas |
| GET | `/api/scan/updates` | Paquetes desactualizados (winget) |
| GET | `/api/scan/wupdates` | Actualizaciones Windows (COM API) |
| GET | `/api/scan/connectivity` | Ping, DNS, latencia, gateway |
| GET | `/api/scan/energy` | Plan de energía, batería, temperaturas |
| GET | `/api/scan/privacy` | Telemetría, permisos, temporales, eventos |
| GET | `/api/scan/inventory` | Inventario hardware detallado |
| GET | `/api/scan/services` | Servicios de Windows |
| GET | `/api/scan/wifi` | Redes WiFi cercanas |
| GET | `/api/scan/certs` | Certificados del almacén de Windows |
| GET | `/api/scan/connections` | TCP establecido hacia el exterior |
| GET | `/api/scan/processes` | Top 15 procesos por CPU+RAM |
| GET | `/api/scan/software` | Inventario de programas instalados |
| GET | `/api/scan/dns` | Servidores DNS por interfaz + DoH |
| GET | `/api/scan/firewall-rules` | Reglas de firewall no estándar |
| GET | `/api/scan/defaults` | Aplicaciones predeterminadas por tipo |
| GET | `/api/scan/boot` | Rendimiento del arranque |
| GET | `/api/scan/bios` | Configuración de BIOS/UEFI |
| GET | `/api/version` | Nombre y versión de la aplicación |
| GET | `/api/perf/snapshot` | Snapshot en tiempo real (polling 2 s) |
| GET | `/api/perf/history` | Snapshots (`?hours=`, 24 por defecto, máx. 90 días) |
| GET | `/api/connectivity/speedtest` | Test de descarga ~10 MB |
| GET | `/api/history` | Lista de escaneos guardados |
| DELETE | `/api/history/<id>` | Elimina un escaneo del historial |
| POST | `/api/history/save` | Guarda escaneo actual con score |
| POST | `/api/update/<package_id>` | Actualiza paquete winget (**escritura**) |
| POST | `/api/wupdate/apply/<update_id>` | Aplica actualización Windows (**escritura**) |
| POST | `/api/driver/update` | Actualiza controlador pnputil (**escritura**) |
| POST | `/api/driver/uninstall` | Desinstala dispositivo pnputil (**escritura**) |
| POST | `/api/cert/delete` | Elimina certificado del almacén (**escritura**) |
| POST | `/api/privacy/clean-temp` | Vacía carpetas temporales (**escritura**) |
| POST | `/api/processes/<pid>/kill` | Termina proceso por PID (**escritura**) |
| POST | `/api/software/uninstall` | Desinstala programa vía winget (**escritura**) |
| POST | `/api/dns/set` | Cambia servidor DNS de una interfaz (**escritura**) |
| POST | `/api/firewall-rules/delete` | Elimina regla de firewall (**escritura**) |
| POST | `/api/defaults/open-settings` | Abre Configuración de apps predeterminadas |
| POST | `/api/quickfix/energy-high` | Activa plan Alto Rendimiento (**escritura**) |
| POST | `/api/quickfix/disable-startup` | Desactiva un programa de inicio sin borrarlo (**escritura**) |
| POST | `/api/quickfix/enable-startup` | Lo reactiva (**escritura**) |
| GET | `/api/watch/events` | Cambios detectados en inicio, servicios y tareas |
| POST | `/api/watch/check` | Compara con la foto anterior y anota los cambios |
| GET | `/api/changes` | Registro de cambios hechos por la app |
| POST | `/api/changes/<id>/undo` | Deshace un cambio (**escritura**) |
| POST | `/api/quickfix/telemetry-off` | Desactiva telemetría Windows (**escritura**) |
| GET | `/api/scan/hardening` | BitLocker, Secure Boot, TPM, Defender, UAC, SmartScreen |
| GET | `/api/status/admin` | Si la app corre elevada |
| GET | `/api/restore/status` | Protección del sistema y último punto |
| POST | `/api/admin/elevate` | Relanza la app con UAC (**escritura**) |
| POST | `/api/restore/create` | Crea un punto de restauración (**escritura**) |
| POST | `/api/benchmark/run` | Ejecuta el benchmark de CPU y disco |
| GET | `/api/benchmark/history` | Resultados anteriores del benchmark |
| POST | `/api/diskmap/scan` | Tamaño de carpetas para el treemap |
| POST | `/api/duplicates/scan` | Busca archivos duplicados |
| POST | `/api/duplicates/delete` | Envía a la Papelera los duplicados elegidos (**escritura**) |
| GET | `/api/notifications/status` | Estado del escaneo silencioso al arrancar |
| POST | `/api/notifications/enable` | Activa el escaneo silencioso (**escritura**) |
| POST | `/api/notifications/disable` | Desactiva el escaneo silencioso (**escritura**) |
| POST | `/api/notifications/test` | Lanza una notificación de prueba |

`/api/driver/uninstall`, `/api/cert/delete`, `/api/software/uninstall` y
`/api/wupdate/apply/<id>` aceptan `restore_point: true` en el cuerpo para crear un
punto de restauración antes, y devuelven en `restore` qué pasó con él.

## Esquema JSON estándar de respuesta

Todos los módulos de escaneo devuelven:

```json
{
  "status": "ok | warning | danger",
  "title": "string",
  "summary": "string legible",
  "issue_count": 0,
  "items": [
    {
      "name": "string",
      "status": "ok | warning | danger",
      "message": "string legible",
      "value": "string corto (87%, 2 BSOD…)",
      "detail": "string técnico opcional"
    }
  ]
}
```

## Navegación (frontend)

- **Overview:** grid de tiles con estado de cada módulo. Clic en tile → vista de módulo.
- **Vista de módulo:** barra con botón "← Resumen" y botón "Analizar módulo".
- **Sidebar:** colapsable a 64 px (solo iconos). Cada item tiene un dot de estado.
- **Escaneo global:** botón "Escanear Sistema" — ejecuta los módulos con un pool de
  4 en paralelo (`SCAN_CONCURRENCY` en `scan.js`).
- **Aviso de privilegios:** banner bajo la topbar cuando la app no corre elevada,
  con botón de reinicio por UAC.
- **Historial:** sección especial (no card) — tabla de escaneos pasados con comparador.
- **Tendencias:** sección especial — sparklines SVG de CPU/RAM/disco de 24 h a 90 días (retención en `perf_history.py`).

## Normas al editar

- Los módulos de `analyzer/` son **stateless**: no guardan estado entre llamadas. Excepción: `history.py`, `perf_history.py`, `benchmark.py`, `changelog.py` y `watch.py` escriben a SQLite.
- El monitor de rendimiento (`perf`) **no** forma parte del escaneo general — es on-demand.
- `boot` sí entra en el escaneo general: tarda menos de un segundo y su valor está
  justo ahí, al lado de `startup` (uno dice qué arranca, el otro cuánto cuesta).
- `firewall-rules`, `software`, `defaults` y `bios` tampoco están en el escaneo general (on-demand).
- Los encabezados de `winget` están en el idioma del sistema. El parser usa aliases bilingües.
- Todas las operaciones de escritura requieren confirmación explícita del usuario en la UI.
- El thread `_perf_recorder` en `app.py` guarda un snapshot cada 300 s (5 min). Solo arranca con `__name__ == '__main__'`.
- **Nunca llames a `subprocess` directamente desde un módulo**: usa `run`, `run_ps` o
  `run_ps_json` de `analyzer/_shell.py`. Son las que ponen `CREATE_NO_WINDOW` (sin eso
  el .exe compilado abre una ventana negra por cada llamada), resuelven la codificación
  y no lanzan excepciones. La única excepción justificada es `notifications.py`, que
  necesita `Popen` para no bloquear.
- Windows (`winget` incluido) emite en la página OEM del sistema, no en UTF-8. La cadena
  `utf-8 → oem → cp1252 → latin-1` vive en `_shell._decode`. No la cambies ni la dupliques.
- PowerShell se invoca con `-EncodedCommand`: no hace falta escapar comillas y el shell
  no reinterpreta el contenido del script.
- **Lo que decide si una acción es peligrosa se comprueba en el servidor, no solo en la
  UI.** `processes._is_killable` es la fuente única para el listado y para el endpoint:
  ocultar el botón no impide que llegue una petición con el PID de `lsass.exe`.
- La CPU por proceso necesita dos lecturas separadas (`processes._sample`). Con una sola
  llamada, `cpu_percent` devuelve el acumulado desde el arranque y sale 0.0 en todos.
- Los tests (`python -m pytest tests/ -q`) no tocan el sistema: prueban parsers y
  heurísticas contra salidas fijadas. Si tocas un parser o un umbral, actualízalos.
  El frontend se prueba con `node --test "tests/js/*.test.js"`.
- Los umbrales de detección de nombres generados al azar están calibrados sobre nombres
  reales (`analyzer/_text.py`). Subirlos "por si acaso" desactiva la detección entera:
  la entropía máxima de una cadena de 12 caracteres distintos es 3,58.
- No añadas dependencias externas sin actualizar `requirements.txt`, los
  `OCULTOS` de `compilar.py` si PyInstaller no las detecta, y este fichero.
- **El evento 100 se pide en una consulta aparte.** En un equipo con muchos retrasos,
  los eventos 101 copan el tope de resultados y expulsan al 100, que es el único que
  trae los tiempos del arranque: quedaba una lista de culpables sin el total.
- **Nunca aconsejes quitar del inicio un componente de Windows.** `boot.py` separa
  los componentes del sistema (MsMpEng y compañía) y los runtimes compartidos
  (WebView2), que no arrancan solos: el consejo genérico mandaba al usuario a
  desactivar el motor antimalware o a buscar en la pestaña Inicio algo que no está.
- **El canal `Diagnostics-Performance/Operational` solo lo leen los administradores.**
  PowerShell devuelve la misma excepción para "sin permisos" que para "sin eventos",
  así que quien lo distingue es `is_admin()`: son cosas distintas y el usuario
  necesita saber cuál le toca. Los eventos aparecen tras
  arranques completos, no al reanudar desde suspensión.
- **En la vigilancia, una consulta fallida no es una lista vacía.** Los colectores de
  `watch.py` devuelven `None` si fallan y se conserva la foto anterior; además hay una
  foto por nivel de privilegios, porque sin elevación no se ven las mismas tareas.
- **La versión vive solo en `analyzer/_version.py`.** De ahí salen el pie del sidebar
  (por Jinja), `/api/version` y `version_info.txt`, que `compilar.py` regenera
  antes de compilar. Al subirla, actualiza también el encabezado del README y pon
  el tag de git correspondiente.
- **El área de cadenas de SMBIOS acaba en dos nulos, no en uno.** Una estructura sin
  cadenas son justo esos dos nulos: si `_smbios._leer_cadenas` salta solo uno, el
  recorrido se desincroniza y a partir de ahí no se reconoce ningún tipo más — con lo
  que desaparecen precisamente los tipos útiles (4, 17, 9), que suelen ir después.
- **`Win32_Processor.VirtualizationFirmwareEnabled` miente cuando hay hipervisor.** Con
  Hyper-V en marcha la consulta pasa por el hipervisor y devuelve False aunque VT-x esté
  activo. `bios._check_virtualizacion` mira antes `HypervisorPresent`.
- **Las asociaciones de archivo no se pueden cambiar por código.** Windows firma cada
  clave `UserChoice` con un hash sobre SID + extensión + ProgId cuyo algoritmo no está
  documentado; si se escribe el ProgId a mano, el sistema detecta la manipulación y
  revierte la asociación. Por eso `defaults.py` solo lee y abre `ms-settings:defaultapps`.
- **Un script nuevo en `static/js/` se añade también a `index.html`**, en su orden: el
  código de primer nivel solo ve lo declarado en los scripts anteriores.
- **Toda llamada a la API desde el JavaScript usa `apiFetch`, nunca `fetch`.** El servidor
  rechaza con un 403 las escrituras sin el token de sesión (`X-PCGuardian-Token`), con
  un `Origin` ajeno o con un `Host` que no sea local: escuchar en 127.0.0.1 no impide
  que otra web abierta en el navegador lance peticiones a este puerto.
- **En un script de PowerShell, los datos se insertan solo con `_shell.ps_quote`.**
  `-EncodedCommand` protege del shell, no del propio PowerShell: entre comillas dobles se
  ejecuta `$(...)`, y las comillas tipográficas cierran un literal igual que la recta.
- **En un `onclick`, los datos se insertan con `jsAttr`, sin comillas alrededor.**
  `escHtml` no escapa la barra invertida y `PCI\VEN` llegaba como `PCIVEN`.
- **La limpieza de temporales conserva lo modificado en las últimas 24 h y la carpeta
  `_MEIPASS`**: el EXE de un solo archivo se ejecuta desde dentro de `%TEMP%`.
- **Desactivar un programa de inicio no borra la entrada `Run`**: se anota en
  `Explorer\StartupApproved`, como el Administrador de tareas (primer byte impar =
  desactivado; las claves WOW6432Node van en `Run32`).
- **Los duplicados van a la Papelera, nunca con `os.unlink`.** En unidades de red o
  extraíbles no hay Papelera, así que `_recycle` se niega a borrar.
- **Toda operación de escritura se anota con `_anotar` en `app.py`.** Los datos para
  deshacer se guardan en el servidor; el cliente solo envía el identificador.
- Las bases de datos (`history.db`, `perf_history.db`, `benchmark.db`, `changes.db`, `watch.db`) viven en
  `%LOCALAPPDATA%\PCGuardian` a través de `_storage.db_path()`, nunca junto al código:
  bajo `Program Files` la carpeta es de solo lectura, y compilada con PyInstaller
  `__file__` apunta a una temporal que Windows borra al cerrar, así que el historial
  no sobrevivía ni a reiniciar la app.
