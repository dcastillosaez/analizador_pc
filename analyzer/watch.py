"""Vigilancia de cambios en lo que arranca solo y aviso cuando algo empeora.

Guarda la última foto de los programas de inicio, los servicios automáticos y
las tareas programadas, y anota lo que aparece, desaparece o cambia. Aparte,
compara cada escaneo silencioso con el anterior para avisar solo de lo nuevo.
"""
import json
import re
import sqlite3
from datetime import datetime

from ._shell import is_admin, run_ps_json
from ._storage import db_path
from .startup import analyze_startup

SOURCES = {"startup": "Programa de inicio",
           "service": "Servicio automático",
           "task": "Tarea programada"}

_RANK = {"ok": 0, "warning": 1, "danger": 2}

# Versiones en rutas y nombres: cambian con cada actualización sin que cambie nada.
_VERSION = re.compile(r"\d+(\.\d+){2,}")
# Windows crea los servicios por usuario con un sufijo distinto en cada sesión.
_PER_USER = re.compile(r"_[0-9a-f]{4,8}$")


def _db() -> str:
    return db_path("watch.db")


def _open() -> sqlite3.Connection:
    con = sqlite3.connect(_db(), timeout=10)
    con.execute("CREATE TABLE IF NOT EXISTS state "
                "(key TEXT PRIMARY KEY, ts TEXT NOT NULL, data TEXT NOT NULL)")
    con.execute("CREATE TABLE IF NOT EXISTS events ("
                " id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL,"
                " source TEXT NOT NULL, kind TEXT NOT NULL,"
                " name TEXT NOT NULL, detail TEXT, before TEXT)")
    return con


def _load(con, key: str):
    row = con.execute("SELECT data FROM state WHERE key = ?", (key,)).fetchone()
    return json.loads(row[0]) if row else None


def _store(con, key: str, data) -> None:
    con.execute("INSERT OR REPLACE INTO state (key, ts, data) VALUES (?, ?, ?)",
                (key, datetime.now().isoformat(timespec="seconds"), json.dumps(data)))


# ── Recogida ────────────────────────────────────────────────────────────────
# Cada colector devuelve {clave: {name, detail, enabled}} o None si la consulta
# falló: un fallo no puede interpretarse como «han desaparecido todos».

def _ps_list(cmd: str):
    """Lista de objetos de PowerShell; None si falla, [] si no hay ninguno."""
    script = ("$ErrorActionPreference='Stop';"
              f"ConvertTo-Json -Compress -Depth 3 -InputObject @({cmd})")
    return run_ps_json(script, timeout=45, default=None)


def _clave(texto: str) -> str:
    return _VERSION.sub("#", texto)


def collect_startup():
    try:
        items = analyze_startup()["items"]
    except Exception:
        return None
    return {
        f"{i['fix_hive']}\\{i['fix_key']}\\{i['fix_name']}": {
            "name": i["fix_name"], "detail": i.get("detail", ""), "enabled": i["enabled"]}
        for i in items
    }


def parse_services(raw: list) -> dict:
    out = {}
    for svc in raw:
        nombre = _PER_USER.sub("", svc.get("Name") or "")
        if nombre:
            out[_clave(nombre)] = {"name": svc.get("DisplayName") or nombre,
                                   "detail": svc.get("PathName") or "", "enabled": True}
    # El nombre visible de un servicio por usuario arrastra el mismo sufijo.
    for dato in out.values():
        dato["name"] = _PER_USER.sub("", dato["name"])
    return out


def collect_services():
    raw = _ps_list("Get-CimInstance Win32_Service | Where-Object { $_.StartMode -eq 'Auto' } "
                   "| Select-Object Name, DisplayName, PathName")
    return None if raw is None else parse_services(raw)


_EN_WINDOWS = re.compile(r'^"?(%windir%|%systemroot%|[a-z]:\\windows)\\', re.IGNORECASE)


def parse_tasks(raw: list) -> dict:
    """Las tareas propias de Windows se omiten: cambian con cada actualización.

    Solo las de `\\Microsoft\\` que ejecutan algo de dentro de Windows (o un
    componente COM); esconder ahí una tarea ajena es un truco conocido.
    """
    out = {}
    for tarea in raw:
        ruta = tarea.get("Path") or "\\"
        acciones = [a for a in (tarea.get("Actions") or []) if a]
        if ruta.startswith("\\Microsoft\\"):
            acciones_ajenas = [a for a in acciones if not _EN_WINDOWS.match(a.strip())]
            if not acciones_ajenas:
                continue
        nombre = ruta + (tarea.get("Name") or "")
        out[_clave(nombre)] = {"name": nombre, "detail": "; ".join(acciones),
                               "enabled": bool(tarea.get("Enabled", True))}
    return out


def collect_tasks():
    raw = _ps_list(
        "Get-ScheduledTask | ForEach-Object { [pscustomobject]@{"
        " Path = $_.TaskPath; Name = $_.TaskName; Enabled = ($_.State -ne 'Disabled');"
        " Actions = @($_.Actions | Where-Object Execute | ForEach-Object "
        "{ (\"$($_.Execute) $($_.Arguments)\").Trim() }) } }")
    return None if raw is None else parse_tasks(raw)


# ── Comparación ─────────────────────────────────────────────────────────────

def diff(anterior: dict, actual: dict) -> list[dict]:
    """Eventos entre dos fotos: added, removed, changed, enabled, disabled."""
    eventos = []
    for clave, dato in actual.items():
        previo = anterior.get(clave)
        if previo is None:
            eventos.append({"kind": "added", "name": dato["name"],
                            "detail": dato["detail"], "before": ""})
            continue
        if _clave(previo["detail"]) != _clave(dato["detail"]):
            eventos.append({"kind": "changed", "name": dato["name"],
                            "detail": dato["detail"], "before": previo["detail"]})
        if previo["enabled"] != dato["enabled"]:
            eventos.append({"kind": "enabled" if dato["enabled"] else "disabled",
                            "name": dato["name"], "detail": dato["detail"], "before": ""})
    eventos += [{"kind": "removed", "name": d["name"], "detail": d["detail"], "before": ""}
                for c, d in anterior.items() if c not in actual]
    return eventos


def check_changes() -> dict:
    """Compara con la foto anterior, anota los eventos y guarda la nueva foto.

    Hay una foto por nivel de privilegios: sin elevación no se ven las mismas
    tareas, y mezclarlas inventaría altas y bajas.
    """
    fotos = {"startup": collect_startup(), "service": collect_services(),
             "task": collect_tasks()}
    nivel = "admin" if is_admin() else "user"
    ahora = datetime.now().isoformat(timespec="seconds")
    eventos, fallidas, primeras = [], [], []
    with _open() as con:
        con.execute("BEGIN IMMEDIATE")  # el escaneo silencioso puede coincidir
        for origen, foto in fotos.items():
            if foto is None:
                fallidas.append(SOURCES[origen])
                continue
            clave = f"{origen}:{nivel}"
            anterior = _load(con, clave)
            if anterior is None:
                primeras.append(SOURCES[origen])
            else:
                eventos += [{**e, "source": origen, "ts": ahora}
                            for e in diff(anterior, foto)]
            _store(con, clave, foto)
        con.executemany(
            "INSERT INTO events (ts, source, kind, name, detail, before) "
            "VALUES (:ts, :source, :kind, :name, :detail, :before)", eventos)
    return {"events": eventos, "failed": fallidas, "baseline": primeras}


def list_events(limit: int = 200) -> list:
    try:
        with _open() as con:
            con.row_factory = sqlite3.Row
            filas = con.execute("SELECT ts, source, kind, name, detail, before FROM events "
                                "ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
        return [dict(f) for f in filas]
    except sqlite3.Error:
        return []


# ── Empeoramiento ───────────────────────────────────────────────────────────

def _resumen_modulo(resultado: dict) -> dict:
    return {"status": resultado.get("status", "ok"),
            "title": resultado.get("title", ""),
            "problems": {i["name"]: i["status"] for i in resultado.get("items", [])
                         if i.get("status") in ("warning", "danger")}}


def worsened(anterior: dict, actual: dict) -> list[str]:
    """Frases con lo que está peor que en el escaneo anterior."""
    peores = []
    for modulo, ahora in actual.items():
        antes = anterior.get(modulo)
        if antes is None:
            continue
        nuevos = [n for n, s in ahora["problems"].items()
                  if _RANK.get(s, 0) > _RANK.get(antes["problems"].get(n), 0)]
        # Cada semana salen versiones nuevas: en actualizaciones solo cuenta
        # que el módulo entero suba de gravedad.
        if modulo == "updates":
            nuevos = []
        if nuevos:
            peores += [f"{ahora['title']}: {n}" for n in nuevos]
        elif _RANK.get(ahora["status"], 0) > _RANK.get(antes["status"], 0):
            peores.append(ahora["title"])
    return peores


def compare_scan(results: dict):
    """Guarda el escaneo y devuelve lo que ha empeorado; None si es el primero."""
    with _open() as con:
        anterior = _load(con, "scan")
        actual = dict(anterior or {})
        for modulo, resultado in results.items():
            # Un módulo que no pudo consultar nada no borra lo que ya se sabía.
            if resultado.get("items") or resultado.get("status") == "ok":
                actual[modulo] = _resumen_modulo(resultado)
        _store(con, "scan", actual)
    return None if anterior is None else worsened(anterior, actual)


def alarming(eventos: list[dict]) -> list[str]:
    """Cambios que merecen aviso: algo nuevo, reactivado o que ejecuta otra cosa."""
    return [f"{SOURCES[e['source']]}: {e['name']}" for e in eventos
            if e["kind"] in ("added", "changed", "enabled")]
