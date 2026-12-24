"""Acciones rápidas de optimización del sistema."""
from ._shell import run
from .startup import STARTUP_KEYS, set_enabled
import re
import winreg

_HP_GUID = "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c"


_POLITICA = r"SOFTWARE\Policies\Microsoft\Windows\DataCollection"


def active_energy_plan() -> str | None:
    """GUID del plan activo, o None si no se puede saber."""
    r = run(["powercfg", "/getactivescheme"], timeout=10)
    m = re.search(r"[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}", r.stdout)
    return m.group(0).lower() if r.ok and m else None


def set_energy_plan(guid: str) -> dict:
    r = run(["powercfg", "/setactive", guid], timeout=10)
    if r.returncode == 0:
        return {"ok": True, "msg": "Plan de energía restaurado."}
    return {"ok": False, "msg": f"Error al cambiar plan: {r.combined[:100]}"}


def set_energy_plan_high() -> dict:
    try:
        r = run(["powercfg", "/setactive", _HP_GUID], timeout=10)
        if r.returncode == 0:
            return {"ok": True, "msg": "Plan de energía cambiado a Alto Rendimiento."}
        # Alias por si el GUID no existe en este equipo
        r2 = run(["powercfg", "/setactive", "SCHEME_MIN"], timeout=10)
        if r2.returncode == 0:
            return {"ok": True, "msg": "Plan de energía cambiado a Alto Rendimiento."}
        err = r.combined[:100]
        return {"ok": False, "msg": f"Error al cambiar plan: {err}"}
    except Exception as e:
        return {"ok": False, "msg": str(e)[:120]}


def set_startup_enabled(hive_str: str, key_path: str, name: str, enabled: bool) -> dict:
    """Activa o desactiva un programa de inicio, como el Administrador de tareas."""
    hive = {"HKCU": winreg.HKEY_CURRENT_USER, "HKLM": winreg.HKEY_LOCAL_MACHINE}.get(hive_str)
    # Solo las claves Run que lista `startup`, y solo entradas que existan.
    if (hive, key_path) not in STARTUP_KEYS or not name:
        return {"ok": False, "msg": "La entrada indicada no es un programa de inicio."}
    try:
        with winreg.OpenKey(hive, key_path, 0, winreg.KEY_READ) as key:
            winreg.QueryValueEx(key, name)
        set_enabled(hive, key_path, name, enabled)
    except FileNotFoundError:
        return {"ok": False, "msg": f"'{name}' ya no existe en el registro."}
    except PermissionError:
        return {"ok": False, "msg": "Permiso denegado. Ejecuta como administrador."}
    except Exception as e:
        return {"ok": False, "msg": str(e)[:120]}
    hecho = "reactivado en" if enabled else "desactivado del"
    return {"ok": True, "msg": f"'{name}' {hecho} arranque automático."}


def telemetry_value() -> int | None:
    """Valor de la política, o None si no está definida."""
    try:
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, _POLITICA) as key:
            return int(winreg.QueryValueEx(key, "AllowTelemetry")[0])
    except FileNotFoundError:
        return None


def restore_telemetry(value: int | None) -> dict:
    """Devuelve la política a como estaba; None significa quitarla."""
    try:
        with winreg.CreateKeyEx(winreg.HKEY_LOCAL_MACHINE, _POLITICA, 0,
                                winreg.KEY_SET_VALUE) as key:
            if value is None:
                try:
                    winreg.DeleteValue(key, "AllowTelemetry")
                except FileNotFoundError:
                    pass
            else:
                winreg.SetValueEx(key, "AllowTelemetry", 0, winreg.REG_DWORD, value)
    except PermissionError:
        return {"ok": False, "msg": "Permiso denegado. Ejecuta como administrador."}
    except Exception as e:
        return {"ok": False, "msg": str(e)[:120]}
    return {"ok": True, "msg": "Telemetría devuelta a su valor anterior."}


def disable_telemetry() -> dict:
    try:
        key = winreg.CreateKeyEx(
            winreg.HKEY_LOCAL_MACHINE, _POLITICA, 0,
            winreg.KEY_SET_VALUE,
        )
        winreg.SetValueEx(key, "AllowTelemetry", 0, winreg.REG_DWORD, 0)
        winreg.CloseKey(key)
        return {
            "ok": True,
            "msg": "Telemetría desactivada (AllowTelemetry=0). Reinicia Windows para aplicar el cambio.",
        }
    except PermissionError:
        return {"ok": False, "msg": "Permiso denegado. Ejecuta como administrador."}
    except Exception as e:
        return {"ok": False, "msg": str(e)[:120]}
