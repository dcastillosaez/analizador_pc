"""Registro de los cambios hechos por la aplicación, con opción de deshacer.

Los datos para deshacer se guardan y se leen aquí: el cliente solo envía el
identificador, así que no puede fabricar una operación.
"""
import json
import sqlite3
from contextlib import closing
from datetime import datetime

from . import dns, quickfix
from ._storage import db_path

_DB = None      # se resuelve al usarse

_DESHACER = {
    "startup":   lambda d: quickfix.set_startup_enabled(d["hive"], d["key"], d["name"], d["enabled"]),
    "dns":       lambda d: dns.restore_dns(d["interface"], d["servers"]),
    "energy":    lambda d: quickfix.set_energy_plan(d["guid"]),
    "telemetry": lambda d: quickfix.restore_telemetry(d["value"]),
}


def _open() -> sqlite3.Connection:
    con = sqlite3.connect(_DB or db_path("changes.db"))
    con.execute(
        "CREATE TABLE IF NOT EXISTS changes ("
        "  id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL,"
        "  description TEXT NOT NULL, kind TEXT, undo TEXT,"
        "  undone INTEGER NOT NULL DEFAULT 0)"
    )
    return con


def record(description: str, kind: str | None = None, undo: dict | None = None) -> None:
    """Anota un cambio. Nunca lanza: el registro no puede romper la acción."""
    try:
        with closing(_open()) as con, con:
            con.execute(
                "INSERT INTO changes (ts, description, kind, undo) VALUES (?,?,?,?)",
                (datetime.now().isoformat(timespec="seconds"), description, kind,
                 json.dumps(undo) if undo is not None else None),
            )
    except Exception:
        pass


def list_changes(limit: int = 100) -> list:
    try:
        with closing(_open()) as con:
            filas = con.execute(
                "SELECT id, ts, description, kind, undo, undone FROM changes "
                "ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
    except Exception:
        return []
    return [{"id": f[0], "ts": f[1], "description": f[2], "undone": bool(f[5]),
             "can_undo": f[3] in _DESHACER and f[4] is not None and not f[5]}
            for f in filas]


def undo(change_id: int) -> dict:
    with closing(_open()) as con:
        fila = con.execute("SELECT kind, undo, undone FROM changes WHERE id = ?",
                           (change_id,)).fetchone()
    if not fila or fila[0] not in _DESHACER or fila[1] is None:
        return {"ok": False, "msg": "Ese cambio no se puede deshacer."}
    if fila[2]:
        return {"ok": False, "msg": "Ese cambio ya se había deshecho."}
    res = _DESHACER[fila[0]](json.loads(fila[1]))
    if res.get("ok"):
        with closing(_open()) as con, con:
            con.execute("UPDATE changes SET undone = 1 WHERE id = ?", (change_id,))
    return res
