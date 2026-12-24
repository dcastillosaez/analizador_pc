"""
Privacidad y Limpieza — telemetría, permisos de apps, archivos temporales
y eventos críticos del sistema (BSODs, fallos de aplicación).
"""
import os
import re
import shutil
import sys
import time
import datetime
import winreg
from pathlib import Path

from ._shell import run_ps_json


# ── Telemetría ────────────────────────────────────────────────────────────────

def _check_telemetry() -> dict:
    LEVELS = {0: "Desactivada", 1: "Básica", 2: "Mejorada", 3: "Completa (máxima)"}
    try:
        key = winreg.OpenKey(
            winreg.HKEY_LOCAL_MACHINE,
            r"SOFTWARE\Policies\Microsoft\Windows\DataCollection",
        )
        val, _ = winreg.QueryValueEx(key, "AllowTelemetry")
        winreg.CloseKey(key)
        level = int(val)
    except FileNotFoundError:
        level = 3  # Sin política = nivel completo por defecto
    except Exception:
        return {"name": "Telemetría de Windows", "status": "ok",
                "message": "No se pudo leer la configuración de telemetría",
                "value": "Desconocido", "detail": ""}

    label  = LEVELS.get(level, f"Nivel {level}")
    status = "ok" if level <= 1 else "warning"
    detail = ("Nivel elevado — Windows envía datos de uso detallados a Microsoft."
              if status == "warning" else
              "Telemetría reducida al mínimo.")
    return {
        "name":    "Telemetría de Windows",
        "status":  status,
        "message": label,
        "value":   label,
        "detail":  detail,
    }


# ── Permisos de aplicaciones ──────────────────────────────────────────────────

_PERMS = {
    "microphone": "Micrófono",
    "webcam":     "Cámara",
    "location":   "Ubicación",
}

def _check_permissions() -> list[dict]:
    results = []
    base = r"SOFTWARE\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore"
    for perm_id, label in _PERMS.items():
        try:
            key = winreg.OpenKey(winreg.HKEY_CURRENT_USER, rf"{base}\{perm_id}")
            val, _ = winreg.QueryValueEx(key, "Value")
            winreg.CloseKey(key)
        except Exception:
            val = "Desconocido"

        if val == "Allow":
            status = "warning"
            desc   = "Acceso global habilitado para todas las apps"
        elif val == "Deny":
            status = "ok"
            desc   = "Acceso denegado a todas las apps"
        else:
            status = "ok"
            desc   = "Solo apps seleccionadas tienen acceso"

        results.append({
            "name":    label,
            "status":  status,
            "message": desc,
            "value":   val if val in ("Allow", "Deny") else "Selectivo",
            "detail":  "Revisa en Configuración › Privacidad" if status == "warning" else "",
        })
    return results


# ── Archivos temporales ───────────────────────────────────────────────────────

_TEMP_DIRS = [
    os.environ.get("TEMP", ""),
    os.environ.get("TMP",  ""),
    r"C:\Windows\Temp",
    r"C:\Windows\Prefetch",
]

# Lo tocado hace menos de esto puede ser de un programa abierto o un instalador.
_EDAD_MINIMA_S = 24 * 3600


def _carpetas_temporales() -> list[str]:
    """TEMP y TMP suelen ser la misma carpeta: se devuelve una sola vez."""
    vistas = {}
    for d in _TEMP_DIRS:
        if d and os.path.isdir(d):
            vistas.setdefault(os.path.normcase(os.path.realpath(d)), d)
    return list(vistas.values())


def _es_carpeta_propia(ruta: str) -> bool:
    """El EXE de un solo archivo se ejecuta desde una carpeta dentro de %TEMP%."""
    propia = getattr(sys, "_MEIPASS", None)
    if not propia:
        return False
    propia = os.path.normcase(os.path.realpath(propia))
    ruta = os.path.normcase(os.path.realpath(ruta))
    return propia == ruta or propia.startswith(ruta + os.sep)


def _medir(entry: Path) -> tuple[int, int, float]:
    """(bytes, archivos, modificación más reciente) de un archivo o carpeta."""
    st = entry.lstat()
    if not entry.is_dir() or entry.is_symlink():
        return st.st_size, 1, st.st_mtime
    total, n, reciente = 0, 0, st.st_mtime
    # scandir ya trae tamaño y fecha en Windows: evita una llamada por archivo.
    pendientes = [str(entry)]
    while pendientes:
        try:
            with os.scandir(pendientes.pop()) as hijos:
                for hijo in hijos:
                    st = hijo.stat(follow_symlinks=False)
                    reciente = max(reciente, st.st_mtime)
                    if hijo.is_dir(follow_symlinks=False):
                        # Una unión lleva fuera de la carpeta temporal.
                        if not getattr(st, "st_reparse_tag", 0):
                            pendientes.append(hijo.path)
                    else:
                        total += st.st_size
                        n += 1
        except OSError:
            continue
    return total, n, reciente


def _entradas_limpiables(carpeta: str):
    """Genera (entrada, bytes, archivos) de lo que se puede borrar sin riesgo.

    La usan el recuento y la limpieza, para que lo anunciado sea lo que se borra.
    Una carpeta se conserva entera si contiene algo reciente.
    """
    limite = time.time() - _EDAD_MINIMA_S
    try:
        entradas = list(Path(carpeta).iterdir())
    except OSError:
        return
    for entry in entradas:
        try:
            if _es_carpeta_propia(str(entry)):
                continue
            size, n, reciente = _medir(entry)
        except OSError:
            continue
        if reciente <= limite:
            yield entry, size, n


def _scan_temp() -> dict:
    total_bytes = 0
    total_files = 0
    accessible_dirs = []

    for d in _carpetas_temporales():
        accessible_dirs.append(d)
        for _, size, n in _entradas_limpiables(d):
            total_bytes += size
            total_files += n

    gb   = total_bytes / 1024**3
    mb   = total_bytes / 1024**2
    size = f"{gb:.2f} GB" if gb >= 1 else f"{mb:.0f} MB"

    status = "danger" if gb >= 5 else "warning" if mb >= 500 else "ok"
    return {
        "bytes":  total_bytes,
        "files":  total_files,
        "size":   size,
        "status": status,
        "dirs":   accessible_dirs,
    }


def _temp_item(info: dict) -> dict:
    status = info["status"]
    msg_map = {
        "danger":  f"⚠ {info['size']} en archivos temporales ({info['files']:,} archivos)",
        "warning": f"{info['size']} en archivos temporales ({info['files']:,} archivos)",
        "ok":      f"{info['size']} en temporales — dentro de lo normal",
    }
    return {
        "name":    "Archivos temporales",
        "status":  status,
        "message": msg_map[status],
        "value":   info["size"],
        "detail":  " · ".join(info["dirs"][:3]) if info["dirs"] else "",
        "_bytes":  info["bytes"],
        "_files":  info["files"],
    }


# ── Eventos críticos (BSODs y fallos de app) ──────────────────────────────────

def _check_events() -> list[dict]:
    results = []

    # BSODs: contar volcados de memoria recientes (30 días)
    minidump = Path(r"C:\Windows\Minidump")
    if minidump.exists():
        try:
            dumps = list(minidump.glob("*.dmp"))
            cutoff = time.time() - 30 * 86400
            recent = [f for f in dumps if f.stat().st_mtime > cutoff]
            if recent:
                status = "danger" if len(recent) >= 3 else "warning"
                results.append({
                    "name":    "Pantallazos azules (BSOD)",
                    "status":  status,
                    "message": f"{len(recent)} volcado(s) de memoria en los últimos 30 días",
                    "value":   f"{len(recent)} BSOD",
                    "detail":  "Puede indicar fallo de hardware, driver o RAM",
                })
            else:
                results.append({
                    "name":    "Pantallazos azules (BSOD)",
                    "status":  "ok",
                    "message": "Sin crasheos detectados en los últimos 30 días",
                    "value":   "Sin BSOD",
                    "detail":  "",
                })
        except Exception:
            pass

    # Errores críticos del Visor de eventos (últimas 72 h) — uno por evento
    try:
        events = run_ps_json(
            "Get-WinEvent -FilterHashtable @{LogName='System';Level=1,2;"
            "StartTime=(Get-Date).AddHours(-72)} -MaxEvents 8 -ErrorAction SilentlyContinue"
            " | Select-Object TimeCreated,Id,LevelDisplayName,ProviderName,"
            "@{n='Msg';e={$_.Message -replace '`n',' ' -replace '`r',' '}} "
            " | ConvertTo-Json -Compress -Depth 2",
            timeout=20, default=[],
        )
        if events:

            for ev in events:
                provider = ev.get("ProviderName") or "Sistema"
                level    = ev.get("LevelDisplayName") or "Error"
                ev_id    = ev.get("Id") or ""
                msg_raw  = ev.get("Msg") or ev.get("Message") or ""
                # Recortar el mensaje a la primera frase útil (max 120 chars)
                msg = " ".join(str(msg_raw).split())[:200]
                if len(msg) == 200:
                    msg = msg[:197] + "…"

                # Fecha legible
                tc = ev.get("TimeCreated") or ""
                try:
                    # PowerShell devuelve algo como "/Date(1234567890000)/"
                    ms = re.search(r"(\d{10,})", str(tc))
                    if ms:
                        ts = datetime.datetime.fromtimestamp(int(ms.group(1)) / 1000)
                        fecha = ts.strftime("%d/%m %H:%M")
                    else:
                        fecha = str(tc)[:16]
                except Exception:
                    fecha = str(tc)[:16]

                status = "danger" if level.lower() in ("critical", "crítico") else "warning"
                results.append({
                    "name":    f"{provider}",
                    "status":  status,
                    "message": msg or f"Evento {ev_id} sin descripción disponible",
                    "value":   level,
                    "detail":  f"ID {ev_id} · {fecha}",
                })
        else:
            results.append({
                "name":    "Errores críticos del sistema",
                "status":  "ok",
                "message": "Sin errores críticos del sistema en las últimas 72 horas",
                "value":   "Sin errores",
                "detail":  "",
            })
    except Exception:
        pass

    return results


# ── Punto de entrada ──────────────────────────────────────────────────────────

def analyze_privacy() -> dict:
    items: list[dict] = []

    items.append(_check_telemetry())
    items.extend(_check_permissions())
    temp_info = _scan_temp()
    items.append(_temp_item(temp_info))
    items.extend(_check_events())

    danger  = sum(1 for i in items if i["status"] == "danger")
    warning = sum(1 for i in items if i["status"] == "warning")

    if danger:
        overall = "danger"
        summary = f"{danger} problema(s) crítico(s) de privacidad o estabilidad."
    elif warning:
        overall = "warning"
        summary = f"{warning} elemento(s) de privacidad requieren atención."
    else:
        overall = "ok"
        summary = "Privacidad correcta y sistema sin errores críticos recientes."

    return {
        "status":      overall,
        "title":       "Privacidad y Limpieza",
        "summary":     summary,
        "issue_count": danger + warning,
        "items":       items,
        "temp_bytes":  temp_info["bytes"],
        "temp_files":  temp_info["files"],
        "temp_size":   temp_info["size"],
    }


# ── Limpieza de temporales (acción de escritura) ──────────────────────────────

def clean_temp() -> dict:
    deleted_bytes = 0
    deleted_files = 0
    errors = 0

    for d in _carpetas_temporales():
        for entry, size, n in _entradas_limpiables(d):
            try:
                if entry.is_dir() and not entry.is_symlink():
                    shutil.rmtree(entry, ignore_errors=True)
                    if entry.exists():          # quedó algo en uso o sin permiso
                        errors += 1
                        resto, n_resto, _ = _medir(entry)
                        size, n = max(0, size - resto), max(0, n - n_resto)
                else:
                    entry.unlink()
                deleted_bytes += size
                deleted_files += n
            except OSError:
                errors += 1

    gb   = deleted_bytes / 1024**3
    mb   = deleted_bytes / 1024**2
    size = f"{gb:.2f} GB" if gb >= 1 else f"{mb:.0f} MB"

    return {
        "success":       True,
        "deleted_files": deleted_files,
        "deleted_size":  size,
        "errors":        errors,
        "message":       (f"Eliminados {deleted_files:,} archivos ({size} liberados). "
                          "Se conserva lo modificado en las últimas 24 horas."),
    }
