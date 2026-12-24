"""Notificaciones programadas — inicio automático + toast Windows."""
import os
import subprocess
import sys
import winreg

from ._shell import ps_argv, ps_quote

_APP_NAME = "PCGuardian"
_RUN_KEY  = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Run"


def _launch_cmd() -> str:
    if getattr(sys, "frozen", False):
        return f'"{sys.executable}" --silent'
    script = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "app.py"))
    return f'"{sys.executable}" "{script}" --silent'


def enable_startup() -> dict:
    try:
        key = winreg.OpenKey(winreg.HKEY_CURRENT_USER, _RUN_KEY, 0, winreg.KEY_SET_VALUE)
        winreg.SetValueEx(key, _APP_NAME, 0, winreg.REG_SZ, _launch_cmd())
        winreg.CloseKey(key)
        return {"ok": True, "msg": "PC Guardian se ejecutará silenciosamente al arrancar Windows."}
    except Exception as e:
        return {"ok": False, "msg": str(e)[:120]}


def disable_startup() -> dict:
    try:
        key = winreg.OpenKey(winreg.HKEY_CURRENT_USER, _RUN_KEY, 0, winreg.KEY_SET_VALUE)
        try:
            winreg.DeleteValue(key, _APP_NAME)
        except FileNotFoundError:
            pass
        winreg.CloseKey(key)
        return {"ok": True, "msg": "PC Guardian eliminado del inicio automático."}
    except Exception as e:
        return {"ok": False, "msg": str(e)[:120]}


def startup_status() -> bool:
    try:
        key = winreg.OpenKey(winreg.HKEY_CURRENT_USER, _RUN_KEY, 0, winreg.KEY_READ)
        try:
            winreg.QueryValueEx(key, _APP_NAME)
            return True
        except FileNotFoundError:
            return False
        finally:
            winreg.CloseKey(key)
    except Exception:
        return False


def _toast_script(title: str, message: str) -> str:
    return (
        "$ErrorActionPreference = 'Stop';"
        "Add-Type -AssemblyName System.Windows.Forms, System.Drawing;"
        "$n = New-Object System.Windows.Forms.NotifyIcon;"
        "$n.Icon = [System.Drawing.SystemIcons]::Shield;"
        f"$n.BalloonTipTitle = {ps_quote(title)};"
        f"$n.BalloonTipText = {ps_quote(message)};"
        "$n.Visible = $true;"
        "$n.ShowBalloonTip(8000);"
        "Start-Sleep -Seconds 9;"
        "$n.Dispose()"
    )


def send_toast(title: str, message: str, verify: bool = False) -> bool:
    """Toast via PowerShell + NotifyIcon (sin dependencias externas).

    Con `verify` espera unos segundos: el script correcto sigue vivo mientras
    se ve el aviso, así que si termina antes es que ha fallado.
    """
    flags = subprocess.CREATE_NO_WINDOW if hasattr(subprocess, "CREATE_NO_WINDOW") else 0
    try:
        proc = subprocess.Popen(
            ps_argv(_toast_script(title, message)),
            creationflags=flags,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    except OSError:
        return False
    if not verify:
        return True
    try:
        return proc.wait(timeout=5) == 0
    except subprocess.TimeoutExpired:
        return True


def run_silent_scan() -> dict:
    """Escaneo ligero para notificaciones al arrancar."""
    from analyzer             import watch
    from analyzer.security    import analyze_security
    from analyzer.protection  import analyze_protection
    from analyzer.updates     import analyze_updates
    from analyzer.maintenance import analyze_maintenance
    from analyzer.privacy     import analyze_privacy

    results = {}
    for name, fn in [
        ("security",    analyze_security),
        ("protection",  analyze_protection),
        ("updates",     analyze_updates),
        ("maintenance", analyze_maintenance),
        ("privacy",     analyze_privacy),
    ]:
        try:
            results[name] = fn()
        except Exception:
            pass

    danger  = sum(1 for r in results.values() if r.get("status") == "danger")
    warning = sum(1 for r in results.values() if r.get("status") == "warning")

    # La vigilancia nunca debe impedir el aviso de lo que ya se sabe.
    try:
        peores = watch.compare_scan(results)
    except Exception:
        peores = None
    try:
        cambios = watch.alarming(watch.check_changes()["events"])
    except Exception:
        cambios = []

    aviso = _aviso(danger, warning, peores, cambios)
    if aviso:
        send_toast(*aviso)

    return {"danger": danger, "warning": warning,
            "worse": peores or [], "changes": cambios}


def _aviso(danger: int, warning: int, peores, cambios: list):
    """Título y texto del toast, o None si no hay nada que contar.

    `peores` es None en el primer escaneo: sin con qué comparar, se resume lo
    que hay. A partir de ahí solo se avisa de lo que ha cambiado a peor.
    """
    if peores is None and not cambios:
        if danger:
            return ("⚠ PC Guardian — Problemas críticos",
                    f"{danger} problema(s) crítico(s) detectados. Abre PC Guardian.")
        if warning:
            return ("PC Guardian — Advertencias",
                    f"{warning} módulo(s) requieren atención.")
        return None
    novedades = (peores or []) + cambios
    if not novedades:
        return None
    texto = "; ".join(novedades[:3])
    if len(novedades) > 3:
        texto += f" y {len(novedades) - 3} más"
    # Windows corta el texto del globo en 255 caracteres.
    return ("⚠ PC Guardian — Hay cambios a revisar", texto[:250])
