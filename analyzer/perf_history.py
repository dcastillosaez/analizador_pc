"""Historial de rendimiento en SQLite — snapshots automáticos cada 5 min."""
import sqlite3
from datetime import datetime, timedelta

from ._storage import db_path

_DB = db_path('perf_history.db')

RETENTION_DAYS = 90
MAX_HOURS = RETENTION_DAYS * 24
MAX_POINTS = 300          # más puntos no caben en la gráfica
_SERIES = ('cpu', 'ram', 'disk', 'gpu')


def _open() -> sqlite3.Connection:
    con = sqlite3.connect(_DB)
    con.execute(
        'CREATE TABLE IF NOT EXISTS snap ('
        '  id   INTEGER PRIMARY KEY AUTOINCREMENT,'
        '  ts   TEXT NOT NULL,'
        '  cpu  REAL,'
        '  ram  REAL,'
        '  disk REAL,'
        '  gpu  REAL'
        ')'
    )
    return con


def record(cpu: float, ram: float, disk: float, gpu=None):
    ts = datetime.now().isoformat(timespec='minutes')
    with _open() as con:
        con.execute('INSERT INTO snap (ts,cpu,ram,disk,gpu) VALUES (?,?,?,?,?)',
                    (ts, cpu, ram, disk, gpu))
        cutoff = (datetime.now() - timedelta(days=RETENTION_DAYS)).isoformat(timespec='minutes')
        con.execute('DELETE FROM snap WHERE ts < ?', (cutoff,))


def _condensar(filas: list[dict], hours: int, puntos: int) -> list[dict]:
    """Agrupa por tramos de tiempo: media para la línea y máximo aparte.

    Sin el máximo, un pico de CPU de cinco minutos desaparecía al promediarlo
    con el resto del tramo.
    """
    if len(filas) <= puntos:
        return filas
    tramo = hours * 3600 / puntos
    grupos: dict[int, list[dict]] = {}
    for f in filas:
        instante = datetime.fromisoformat(f['ts']).timestamp()
        grupos.setdefault(int(instante // tramo), []).append(f)

    salida = []
    for grupo in grupos.values():
        punto = {'ts': grupo[0]['ts']}
        for serie in _SERIES:
            valores = [f[serie] for f in grupo if f[serie] is not None]
            punto[serie] = round(sum(valores) / len(valores), 1) if valores else None
            punto[f'{serie}_max'] = max(valores) if valores else None
        salida.append(punto)
    return salida


def get_history(hours: int = 24) -> list:
    hours = max(1, min(int(hours), MAX_HOURS))
    try:
        cutoff = (datetime.now() - timedelta(hours=hours)).isoformat(timespec='minutes')
        with _open() as con:
            rows = con.execute(
                'SELECT ts, cpu, ram, disk, gpu FROM snap WHERE ts >= ? ORDER BY ts',
                (cutoff,),
            ).fetchall()
        filas = [{'ts': r[0], 'cpu': r[1], 'ram': r[2], 'disk': r[3], 'gpu': r[4]}
                 for r in rows]
        return _condensar(filas, hours, MAX_POINTS)
    except Exception:
        return []
