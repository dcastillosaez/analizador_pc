"""Vigilancia de cambios y aviso de empeoramiento, sin tocar el sistema."""
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from analyzer import notifications, watch  # noqa: E402


@pytest.fixture(autouse=True)
def base_temporal(tmp_path, monkeypatch):
    monkeypatch.setattr(watch, "_db", lambda: str(tmp_path / "watch.db"))
    monkeypatch.setattr(watch, "is_admin", lambda: False)


def _entrada(detail="c:\\app.exe", enabled=True, name="App"):
    return {"name": name, "detail": detail, "enabled": enabled}


def _fotos(monkeypatch, startup=None, service=None, task=None):
    monkeypatch.setattr(watch, "collect_startup", lambda: startup)
    monkeypatch.setattr(watch, "collect_services", lambda: service)
    monkeypatch.setattr(watch, "collect_tasks", lambda: task)


class TestCambios:
    def test_la_primera_foto_no_genera_eventos(self, monkeypatch):
        _fotos(monkeypatch, {"a": _entrada()}, {}, {})
        res = watch.check_changes()
        assert res["events"] == [] and len(res["baseline"]) == 3

    def test_alta_baja_y_modificacion(self):
        antes = {"a": _entrada(name="A"), "b": _entrada(name="B")}
        ahora = {"a": _entrada("c:\\otro.exe", name="A"), "c": _entrada(name="C")}
        assert [(e["kind"], e["name"]) for e in watch.diff(antes, ahora)] == [
            ("changed", "A"), ("added", "C"), ("removed", "B")]

    def test_subir_de_version_no_es_un_cambio(self):
        antes = {"a": _entrada("c:\\x\\4.18.2301.6\\s.exe")}
        ahora = {"a": _entrada("c:\\x\\4.18.2402.1\\s.exe")}
        assert watch.diff(antes, ahora) == []

    def test_desactivar_se_anota_pero_no_alarma(self):
        eventos = watch.diff({"a": _entrada()}, {"a": _entrada(enabled=False)})
        assert [e["kind"] for e in eventos] == ["disabled"]
        assert watch.alarming([{**eventos[0], "source": "startup"}]) == []

    def test_una_consulta_fallida_no_borra_la_foto(self, monkeypatch):
        _fotos(monkeypatch, {"a": _entrada()}, {}, {})
        watch.check_changes()
        _fotos(monkeypatch, None, {}, {})
        res = watch.check_changes()
        assert res["events"] == [] and res["failed"] == ["Programa de inicio"]
        _fotos(monkeypatch, {"a": _entrada()}, {}, {})
        assert watch.check_changes()["events"] == []

    def test_cada_nivel_de_privilegios_tiene_su_foto(self, monkeypatch):
        _fotos(monkeypatch, {}, {}, {})
        watch.check_changes()
        monkeypatch.setattr(watch, "is_admin", lambda: True)
        _fotos(monkeypatch, {}, {}, {"t": _entrada()})
        assert watch.check_changes()["events"] == []

    def test_los_eventos_quedan_guardados(self, monkeypatch):
        _fotos(monkeypatch, {}, {}, {})
        watch.check_changes()
        _fotos(monkeypatch, {"a": _entrada()}, {}, {})
        watch.check_changes()
        assert watch.list_events()[0]["kind"] == "added"


class TestParsers:
    def test_servicios_por_usuario_sin_sufijo(self):
        uno = watch.parse_services([{"Name": "WpnUserService_14c3b7",
                                     "DisplayName": "Avisos_14c3b7", "PathName": "s"}])
        otro = watch.parse_services([{"Name": "WpnUserService_9ab01",
                                      "DisplayName": "Avisos_9ab01", "PathName": "s"}])
        assert uno == otro

    def test_tareas_de_windows_se_omiten_salvo_si_ejecutan_algo_ajeno(self):
        tareas = watch.parse_tasks([
            {"Path": "\\Microsoft\\Windows\\X\\", "Name": "propia",
             "Actions": ["%windir%\\system32\\a.exe"], "Enabled": True},
            {"Path": "\\Microsoft\\Windows\\X\\", "Name": "com", "Actions": [], "Enabled": True},
            {"Path": "\\Microsoft\\Windows\\X\\", "Name": "colada",
             "Actions": ["C:\\Users\\a\\AppData\\m.exe"], "Enabled": True},
            {"Path": "\\", "Name": "mia", "Actions": ["c:\\b.exe"], "Enabled": False},
        ])
        assert sorted(tareas) == ["\\Microsoft\\Windows\\X\\colada", "\\mia"]
        assert tareas["\\mia"]["enabled"] is False


def _modulo(status="ok", problemas=(), title="Seguridad"):
    items = [{"name": n, "status": s} for n, s in problemas] or [{"name": "-", "status": "ok"}]
    return {"status": status, "title": title, "items": items}


class TestEmpeoramiento:
    def test_primer_escaneo_sin_comparacion(self):
        assert watch.compare_scan({"security": _modulo()}) is None

    def test_solo_avisa_de_lo_nuevo_o_agravado(self):
        watch.compare_scan({"security": _modulo("warning", [("a", "warning")])})
        assert watch.compare_scan(
            {"security": _modulo("warning", [("a", "warning")])}) == []
        assert watch.compare_scan(
            {"security": _modulo("danger", [("a", "danger")])}) == ["Seguridad: a"]
        assert watch.compare_scan({"security": _modulo()}) == []

    def test_actualizaciones_nuevas_no_avisan(self):
        watch.compare_scan({"updates": _modulo("warning", [("a", "warning")])})
        assert watch.compare_scan(
            {"updates": _modulo("warning", [("a", "warning"), ("b", "warning")])}) == []

    def test_un_modulo_fallido_conserva_lo_anterior(self):
        lleno = {"security": _modulo("warning", [("a", "warning")])}
        watch.compare_scan(lleno)
        watch.compare_scan({"security": {"status": "warning", "items": []}})
        assert watch.compare_scan(lleno) == []


class TestAviso:
    def test_primer_escaneo_resume_lo_que_hay(self):
        assert "crítico" in notifications._aviso(1, 0, None, [])[1]
        assert notifications._aviso(0, 0, None, []) is None

    def test_sin_empeorar_no_avisa_aunque_siga_habiendo_problemas(self):
        assert notifications._aviso(2, 3, [], []) is None

    def test_texto_recortado(self):
        texto = notifications._aviso(0, 0, [], [f"Tarea: {i}" for i in range(5)])[1]
        assert texto.endswith("y 2 más") and len(texto) <= 250


def test_la_firma_cacheada_se_sigue_devolviendo(monkeypatch):
    """Sin esto, el segundo escaneo daba por no firmados los binarios ya vistos."""
    from analyzer import signatures
    monkeypatch.setattr(signatures, "_cache", {})
    monkeypatch.setattr(signatures, "run_ps_json", lambda *a, **k: [
        {"Path": "c:\\a.exe", "Status": "Valid", "Signer": "CN=X"}])
    primera = signatures.check_signatures(["c:\\a.exe"])
    assert signatures.check_signatures(["c:\\a.exe"]) == primera != {}


class TestTendencias:
    @pytest.fixture(autouse=True)
    def base(self, tmp_path, monkeypatch):
        from analyzer import perf_history
        monkeypatch.setattr(perf_history, "_DB", str(tmp_path / "perf.db"))
        self.ph = perf_history

    def test_condensar_conserva_los_picos(self):
        filas = [{"ts": f"2026-01-01T{h:02d}:{m:02d}", "cpu": 90.0 if (h, m) == (3, 0) else 10.0,
                  "ram": 50.0, "disk": 50.0, "gpu": None}
                 for h in range(24) for m in range(0, 60, 5)]
        puntos = self.ph._condensar(filas, 24, 12)
        assert len(puntos) <= 13
        assert max(p["cpu_max"] for p in puntos) == 90.0
        assert puntos[0]["gpu"] is None

    def test_no_se_pide_mas_de_lo_que_se_conserva(self):
        self.ph.record(1, 2, 3)
        assert len(self.ph.get_history(10 ** 9)) == 1
