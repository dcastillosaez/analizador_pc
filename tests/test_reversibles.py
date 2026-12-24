"""Tests de las acciones reversibles: Papelera, inicio, registro y deshacer.

No tocan el sistema: el registro de Windows y las órdenes van simulados y la
base de datos vive en una carpeta temporal.
"""
import sys
import winreg
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import app as app_mod  # noqa: E402
from analyzer import _recycle, _shell, changelog, dns, startup  # noqa: E402

BASE = "http://127.0.0.1:8765"
CABECERAS = {"X-PCGuardian-Token": app_mod._API_TOKEN}
RUN = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Run"
ENTRADA = {"hive": "HKCU", "key": RUN, "name": "App"}


@pytest.fixture(autouse=True)
def base_temporal(tmp_path, monkeypatch):
    monkeypatch.setattr(changelog, "_DB", str(tmp_path / "changes.db"))


@pytest.fixture
def cliente():
    return app_mod.app.test_client()


def _post(cliente, url, **kw):
    return cliente.post(url, base_url=BASE, headers=CABECERAS, **kw).get_json()


class TestPapelera:
    @pytest.mark.parametrize("ruta", [r"\\servidor\recurso\a.txt",
                                      "C:\\" + "a" * 300])
    def test_no_borra_si_no_hay_papelera(self, ruta):
        assert _recycle.motivo_sin_papelera(ruta)
        with pytest.raises(OSError):
            _recycle.enviar_a_papelera(ruta)


class TestEstadoDeInicio:
    def test_la_clave_de_32_bits_va_a_run32(self):
        assert startup._approved_key(RUN).endswith(r"StartupApproved\Run")
        clave32 = r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Run"
        assert startup._approved_key(clave32).endswith(r"StartupApproved\Run32")

    @pytest.mark.parametrize("primer,activa", [(2, True), (6, True), (3, False)])
    def test_lee_la_anotacion(self, monkeypatch, primer, activa):
        class Clave:
            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

        monkeypatch.setattr(startup.winreg, "OpenKey", lambda *a: Clave())
        monkeypatch.setattr(startup.winreg, "QueryValueEx",
                            lambda k, n: (bytes([primer]) + bytes(11), 3))
        assert startup.is_enabled(winreg.HKEY_CURRENT_USER, RUN, "App") is activa

    def test_sin_anotacion_esta_activa(self, monkeypatch):
        def falta(*a):
            raise FileNotFoundError
        monkeypatch.setattr(startup.winreg, "OpenKey", falta)
        assert startup.is_enabled(winreg.HKEY_CURRENT_USER, RUN, "App")

    def test_lo_sospechoso_sigue_marcado_aunque_este_desactivado(self):
        item = {"name": "x", "status": "danger", "message": "m", "value": "Sospechoso"}
        startup._marcar_desactivada(item)
        assert (item["status"], item["value"]) == ("danger", "Desactivado")


class TestRegistroDeCambios:
    def test_desactivar_se_anota_y_se_deshace(self, cliente, monkeypatch):
        hechos = []
        falso = lambda h, k, n, e: hechos.append((n, e)) or {"ok": True, "msg": "ok"}
        monkeypatch.setattr(app_mod, "set_startup_enabled", falso)
        monkeypatch.setattr(changelog.quickfix, "set_startup_enabled", falso)

        _post(cliente, "/api/quickfix/disable-startup", json=ENTRADA)
        cambio = cliente.get("/api/changes", base_url=BASE).get_json()[0]
        assert cambio["can_undo"] and "App" in cambio["description"]

        url = f"/api/changes/{cambio['id']}/undo"
        assert _post(cliente, url)["ok"] is True
        assert hechos == [("App", False), ("App", True)]
        assert _post(cliente, url)["ok"] is False          # solo una vez
        assert len(hechos) == 2

    def test_lo_que_falla_no_se_anota(self, cliente, monkeypatch):
        monkeypatch.setattr(app_mod, "set_startup_enabled",
                            lambda *a: {"ok": False, "msg": "no"})
        _post(cliente, "/api/quickfix/disable-startup", json=ENTRADA)
        assert changelog.list_changes() == []

    def test_si_deshacer_falla_se_puede_reintentar(self, monkeypatch):
        changelog.record("plan", "energy", {"guid": "g"})
        monkeypatch.setattr(changelog.quickfix, "set_energy_plan",
                            lambda g: {"ok": False, "msg": "no"})
        assert changelog.undo(changelog.list_changes()[0]["id"])["ok"] is False
        assert changelog.list_changes()[0]["can_undo"]

    def test_sin_datos_no_ofrece_deshacer(self):
        changelog.record("Desinstalado algo")
        cambio = changelog.list_changes()[0]
        assert not cambio["can_undo"]
        assert changelog.undo(cambio["id"])["ok"] is False
        assert changelog.undo(999)["ok"] is False

    @pytest.mark.parametrize("servidores,esperado", [
        ([], "dhcp"), (["9.9.9.9"], "static")])
    def test_restaurar_dns(self, monkeypatch, servidores, esperado):
        ordenes = []
        monkeypatch.setattr(dns, "run", lambda argv, **k: ordenes.append(argv)
                            or _shell.ShellResult(returncode=0))
        assert dns.restore_dns("Wi-Fi", servidores)["ok"]
        assert esperado in ordenes[0]

    @pytest.mark.parametrize("salida,esperado", [
        ("DNS=", []), ("DNS=1.1.1.1,8.8.8.8", ["1.1.1.1", "8.8.8.8"]), ("", None)])
    def test_lee_los_dns_fijados(self, monkeypatch, salida, esperado):
        monkeypatch.setattr(dns, "run_ps", lambda *a, **k:
                            _shell.ShellResult(returncode=0, stdout=salida))
        assert dns.current_static_servers("Wi-Fi") == esperado


class TestPuntoDeRestauracionEnLasRutas:
    @pytest.mark.parametrize("url,funcion", [
        ("/api/cert/delete", "delete_cert"),
        ("/api/software/uninstall", "uninstall_software"),
        ("/api/wupdate/apply/x", "apply_windows_update"),
    ])
    @pytest.mark.parametrize("pedido", [True, False])
    def test_solo_si_se_pide_y_antes_de_actuar(self, cliente, monkeypatch,
                                                url, funcion, pedido):
        orden = []
        monkeypatch.setattr(app_mod, "create_restore_point",
                            lambda d: orden.append("punto") or {"success": True})
        monkeypatch.setattr(app_mod, funcion,
                            lambda *a: orden.append("accion") or {"ok": True})
        r = _post(cliente, url, json={"restore_point": pedido})
        assert orden == (["punto", "accion"] if pedido else ["accion"])
        assert bool(r["restore"]) is pedido
