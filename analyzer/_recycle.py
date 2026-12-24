"""Envío de archivos a la Papelera de reciclaje (SHFileOperationW)."""
import ctypes
import os
from ctypes import wintypes

_FO_DELETE = 3
_FOF_SILENT = 0x0004
_FOF_NOCONFIRMATION = 0x0010
_FOF_ALLOWUNDO = 0x0040
_FOF_NOERRORUI = 0x0400
# Si el archivo no cabe en la Papelera, Windows pregunta antes de borrarlo del todo.
_FOF_WANTNUKEWARNING = 0x4000
_DRIVE_FIXED = 3


class _SHFILEOPSTRUCTW(ctypes.Structure):
    _fields_ = [
        ("hwnd", wintypes.HWND),
        ("wFunc", wintypes.UINT),
        ("pFrom", wintypes.LPCWSTR),
        ("pTo", wintypes.LPCWSTR),
        ("fFlags", ctypes.c_ushort),
        ("fAnyOperationsAborted", wintypes.BOOL),
        ("hNameMappings", ctypes.c_void_p),
        ("lpszProgressTitle", wintypes.LPCWSTR),
    ]


def motivo_sin_papelera(path: str) -> str | None:
    """None si Windows puede mandar `path` a la Papelera.

    En unidades de red y extraíbles no hay Papelera: «borrar» es definitivo.
    """
    raiz = os.path.splitdrive(os.path.abspath(path))[0] + "\\"
    if ctypes.windll.kernel32.GetDriveTypeW(raiz) != _DRIVE_FIXED:
        return "está en una unidad sin Papelera (red o extraíble)"
    if len(os.path.abspath(path)) >= 260:
        return "su ruta es demasiado larga para la Papelera"
    return None


def enviar_a_papelera(path: str) -> None:
    """Manda un archivo a la Papelera. Lanza OSError si no puede."""
    path = os.path.abspath(path)
    motivo = motivo_sin_papelera(path)
    if motivo:
        raise OSError(motivo)
    # pFrom es una lista de rutas terminada en dos nulos; el búfer añade el segundo.
    origen = ctypes.create_unicode_buffer(path + "\0")
    op = _SHFILEOPSTRUCTW(
        wFunc=_FO_DELETE,
        pFrom=ctypes.cast(origen, wintypes.LPCWSTR),
        fFlags=(_FOF_ALLOWUNDO | _FOF_NOCONFIRMATION | _FOF_SILENT
                | _FOF_NOERRORUI | _FOF_WANTNUKEWARNING),
    )
    codigo = ctypes.windll.shell32.SHFileOperationW(ctypes.byref(op))
    if codigo or op.fAnyOperationsAborted or os.path.exists(path):
        raise OSError(f"Windows no pudo enviarlo a la Papelera (código {codigo})")
