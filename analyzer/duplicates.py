"""Archivos duplicados — búsqueda por hash MD5 con eliminación selectiva."""
import filecmp
import hashlib
import os
from collections import defaultdict

from ._recycle import enviar_a_papelera

_MIN_SIZE  = 1024          # ignorar archivos < 1 KB
_MAX_FILES = 8000
_SKIP_DIRS = {"$RECYCLE.BIN", "System Volume Information", ".git",
              "node_modules", "__pycache__"}


def _md5(path: str) -> str | None:
    h = hashlib.md5()
    try:
        with open(path, "rb") as f:
            while chunk := f.read(65536):
                h.update(chunk)
        return h.hexdigest()
    except (PermissionError, OSError):
        return None


def _fmt(b: int) -> str:
    if b >= 1 << 30: return f"{b/(1<<30):.1f} GB"
    if b >= 1 << 20: return f"{b/(1<<20):.1f} MB"
    return f"{b/(1<<10):.1f} KB"


def find_duplicates(path: str) -> dict:
    path = os.path.abspath(os.path.expandvars(path or os.path.expanduser("~")))
    if not os.path.isdir(path):
        return {"error": f"Ruta no válida: {path}", "groups": [],
                "total_wasted": 0, "scanned": 0}

    # Paso 1: agrupar por tamaño
    by_size: dict[int, list] = defaultdict(list)
    scanned = 0

    for root, dirs, files in os.walk(path):
        dirs[:] = [d for d in dirs if d not in _SKIP_DIRS and not d.startswith(".")]
        for fname in files:
            if scanned >= _MAX_FILES:
                break
            fpath = os.path.join(root, fname)
            try:
                sz = os.path.getsize(fpath)
                if sz >= _MIN_SIZE:
                    by_size[sz].append(fpath)
                    scanned += 1
            except OSError:
                pass

    # Paso 2: hashear solo los que comparten tamaño
    by_hash: dict[str, list] = defaultdict(list)
    for sz, paths in by_size.items():
        if len(paths) < 2:
            continue
        for p in paths:
            h = _md5(p)
            if h:
                by_hash[h].append(p)

    # Construir grupos
    groups = []
    total_wasted = 0

    for h, paths in by_hash.items():
        if len(paths) < 2:
            continue
        infos = []
        for p in paths:
            try:
                st = os.stat(p)
                infos.append({"path": p, "name": os.path.basename(p),
                               "size": st.st_size, "mtime": st.st_mtime,
                               "size_label": _fmt(st.st_size)})
            except OSError:
                infos.append({"path": p, "name": os.path.basename(p),
                               "size": 0, "mtime": 0, "size_label": "—"})

        infos.sort(key=lambda x: x["mtime"], reverse=True)  # más reciente primero
        wasted = sum(i["size"] for i in infos[1:])
        total_wasted += wasted

        groups.append({"hash": h[:8], "size": infos[0]["size"],
                       "size_label": infos[0]["size_label"],
                       "count": len(infos), "wasted": wasted,
                       "wasted_label": _fmt(wasted), "files": infos})

    groups.sort(key=lambda g: g["wasted"], reverse=True)

    return {
        "path":          path,
        "scanned":       scanned,
        "groups":        groups[:100],
        "total_groups":  len(groups),
        "total_wasted":  total_wasted,
        "wasted_label":  _fmt(total_wasted) if total_wasted else "0 KB",
    }


def _motivo_para_no_borrar(p: str, keep: str) -> str | None:
    """None si `p` es una copia exacta de `keep` y distinta de él."""
    if not os.path.isfile(p):
        return "ya no existe"
    if os.path.samefile(p, keep):
        return "es el mismo archivo que se conserva"
    if not filecmp.cmp(p, keep, shallow=False):
        return "su contenido ya no coincide con el que se conserva"
    return None


def delete_files(paths: list, keep: str) -> dict:
    """Borra `paths` solo si cada uno es copia exacta de `keep`.

    La comprobación se hace aquí y no en la UI: así ninguna petición puede
    borrar un archivo cualquiera, ni dejar un grupo sin su última copia.
    """
    if not isinstance(keep, str) or not os.path.isfile(keep):
        return {"ok": False, "deleted": 0, "freed": 0, "freed_label": "0 KB", "errors": [],
                "msg": "No se encuentra el archivo que debía conservarse. No se ha borrado nada."}

    deleted, errors, freed = [], [], 0
    for p in paths:
        try:
            p = os.path.abspath(p)
            motivo = _motivo_para_no_borrar(p, keep)
            if motivo:
                errors.append(f"{os.path.basename(p)}: {motivo}")
                continue
            size = os.path.getsize(p)
            enviar_a_papelera(p)
            freed += size
            deleted.append(p)
        except Exception as e:
            errors.append(f"{p}: {e}")

    msg = (f"{len(deleted)} archivo(s) enviado(s) a la Papelera ({_fmt(freed)}). "
           "El espacio se libera al vaciarla."
           if deleted else "No se envió ningún archivo a la Papelera.")
    if errors:
        msg += "\n\nOmitidos:\n" + "\n".join(errors[:10])
    return {
        "ok":      not errors,
        "deleted": len(deleted),
        "freed":   freed,
        "freed_label": _fmt(freed) if freed else "0 KB",
        "errors":  errors,
        "msg":     msg,
    }
