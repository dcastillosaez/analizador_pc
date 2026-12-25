"""Tests de la protección de la API y de las operaciones de escritura.

Ninguno toca el sistema: lo que borra trabaja en carpetas temporales de pytest
y lo que llama a Windows va simulado. PowerShell solo se usa para analizar la
sintaxis de los scripts o devolver texto.
"""
import os
import re
import subprocess
import sys
import time
from pathlib import Path

import pytest

RAIZ = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RAIZ))

import app as app_mod  # noqa: E402
from analyzer import (_shell, drivers, duplicates, firewall_rules, notifications,  # noqa: E402
                      privacy, quickfix, restore, signatures)

BASE = "http://127.0.0.1:8765"
TOKEN = {"X-PCGuardian-Token": app_mod._API_TOKEN}


@pytest.fixture
def cliente():
    return app_mod.app.test_client()


def _errores_de_sintaxis(script: str) -> int:
    res = _shell.run_ps(
        "$e = $null; [void][System.Management.Automation.Language.Parser]::ParseInput("
        f"{_shell.ps_quote(script)}, [ref]$null, [ref]$e); $e.Count")
    return int(res.stdout.strip())


# ── Peticiones de otras webs ──────────────────────────────────────────────────

class TestProteccionDeLaApi:
    RUTA = "/api/duplicates/delete"

    def test_escritura_legitima(self, cliente):
        r = cliente.post(self.RUTA, base_url=BASE, json={"paths": []},
                         headers={**TOKEN, "Origin": BASE})
        assert r.status_code == 200

    @pytest.mark.parametrize("cabeceras", [
        {},
        {"X-PCGuardian-Token": "otro"},
        {"X-PCGuardian-Token": "ñ"},
        {**TOKEN, "Origin": "https://evil.example"},
        {**TOKEN, "Origin": "null"},
        {**TOKEN, "Origin": "http://127.0.0.1:3000"},
    ])
    def test_rechaza_token_u_origen_ajenos(self, cliente, cabeceras):
        r = cliente.post(self.RUTA, base_url=BASE, json={"paths": []}, headers=cabeceras)
        assert r.status_code == 403
        assert r.get_json()["ok"] is False

    @pytest.mark.parametrize("host", ["evil.example", "evil.example:8765",
                                      "127.0.0.1.evil.example:8765"])
    def test_rechaza_host_ajeno_tambien_al_leer(self, cliente, host):
        r = cliente.get("/", base_url=f"http://{host}")
        assert r.status_code == 403
        assert app_mod._API_TOKEN not in r.get_data(as_text=True)

    def test_todas_las_rutas_de_escritura_exigen_token(self, cliente):
        probadas = 0
        for regla in app_mod.app.url_map.iter_rules():
            for metodo in regla.methods - {"GET", "HEAD", "OPTIONS"}:
                url = re.sub(r"<int:\w+>", "1", regla.rule)
                url = re.sub(r"<[^>]+>", "x", url)
                assert cliente.open(url, method=metodo, base_url=BASE).status_code == 403, url
                probadas += 1
        assert probadas >= 20

    def test_la_pagina_entrega_el_token_y_no_se_incrusta(self, cliente):
        r = cliente.get("/", base_url=BASE)
        assert f'name="api-token" content="{app_mod._API_TOKEN}"' in r.get_data(as_text=True)
        assert r.headers["Cache-Control"] == "no-store"
        assert r.headers["X-Frame-Options"] == "DENY"


# ── Inyección en PowerShell ───────────────────────────────────────────────────

HOSTILES = ["$(Write-Output INYECTADO)", "'; Write-Output INYECTADO; '",
            "\u2019; Write-Output INYECTADO; \u2018", "a'\u2019b\u201a\u201b", '" `$x']


class TestEscapadoPowerShell:
    def test_el_texto_llega_literal(self):
        lista = ",".join(_shell.ps_quote(h) for h in HOSTILES)
        res = _shell.run_ps(f"@({lista}) | ForEach-Object {{ $_ }}")
        assert res.stdout.splitlines() == HOSTILES

    @pytest.mark.parametrize("script", [
        lambda h: firewall_rules._script_borrado(h),
        lambda h: signatures._script([h]),
        lambda h: notifications._toast_script(h, h),
    ])
    def test_los_scripts_usan_el_escapado(self, script):
        for h in HOSTILES:
            assert _shell.ps_quote(h) in script(h)

    def test_el_punto_de_restauracion_usa_el_escapado(self, monkeypatch):
        vistos = []
        monkeypatch.setattr(restore, "run_ps", lambda s, **k: vistos.append(s) or
                            _shell.ShellResult(returncode=0, stdout="OK"))
        restore.create_restore_point("x\u2019; Write-Output INYECTADO; \u2018")
        assert "-Description 'x\u2019\u2019; Write-Output INYECTADO; \u2018\u2018' " in vistos[0]


class TestBorrarReglaDeFirewall:
    def test_script_valido_y_sin_comodines(self):
        script = firewall_rules._script_borrado("*")
        assert _errores_de_sintaxis(script) == 0
        assert "-DisplayName" not in script
        assert firewall_rules._PS_REGLAS in script      # solo las reglas listadas

    def test_regla_inexistente_no_es_un_exito(self, monkeypatch):
        monkeypatch.setattr(firewall_rules, "run_ps", lambda *a, **k:
                            _shell.ShellResult(returncode=0, stdout="NOT_FOUND"))
        assert firewall_rules.delete_firewall_rule("x")["ok"] is False


# ── Registro ──────────────────────────────────────────────────────────────────

class TestDeshabilitarInicio:
    RUN = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Run"

    @pytest.fixture
    def cambios(self, monkeypatch):
        vistos = []

        class Clave:
            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

        monkeypatch.setattr(quickfix.winreg, "OpenKey", lambda *a: Clave())
        monkeypatch.setattr(quickfix.winreg, "QueryValueEx", lambda k, n: ("x.exe", 1))
        monkeypatch.setattr(quickfix, "set_enabled",
                            lambda h, k, n, e: vistos.append((n, e)))
        return vistos

    @pytest.mark.parametrize("hive,clave,nombre", [
        ("HKLM", r"SYSTEM\CurrentControlSet\Services\Dnscache", "Start"),
        ("", RUN, "App"),
        ("HKCU", r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Run", "App"),
        ("HKCU", RUN, ""),
    ])
    def test_rechaza_lo_que_no_es_inicio(self, cambios, hive, clave, nombre):
        assert quickfix.set_startup_enabled(hive, clave, nombre, False)["ok"] is False
        assert cambios == []

    @pytest.mark.parametrize("activar", [True, False])
    def test_cambia_una_entrada_run(self, cambios, activar):
        assert quickfix.set_startup_enabled("HKCU", self.RUN, "App", activar)["ok"] is True
        assert cambios == [("App", activar)]


# ── Duplicados ────────────────────────────────────────────────────────────────

class TestBorrarDuplicados:
    @pytest.fixture
    def archivos(self, tmp_path, monkeypatch):
        # La Papelera real no se toca: aquí importa qué se decide borrar.
        monkeypatch.setattr(duplicates, "enviar_a_papelera", os.unlink)
        for nombre, datos in (("a", b"igual"), ("b", b"igual"), ("c", b"otros")):
            (tmp_path / nombre).write_bytes(datos)
        return tmp_path

    def test_borra_la_copia(self, archivos):
        r = duplicates.delete_files([str(archivos / "b")], str(archivos / "a"))
        assert r["ok"] and r["deleted"] == 1
        assert (archivos / "a").exists() and not (archivos / "b").exists()

    def test_respeta_un_archivo_distinto(self, archivos):
        r = duplicates.delete_files([str(archivos / "c")], str(archivos / "a"))
        assert not r["ok"] and (archivos / "c").exists()

    def test_no_borra_el_que_se_conserva(self, archivos):
        disfrazado = os.path.join(str(archivos), ".", "A" if os.name == "nt" else "a")
        r = duplicates.delete_files([disfrazado], str(archivos / "a"))
        assert not r["ok"] and (archivos / "a").exists()

    @pytest.mark.parametrize("keep", ["", None, "no-existe"])
    def test_sin_original_no_borra_nada(self, archivos, keep):
        r = duplicates.delete_files([str(archivos / "b")], keep)
        assert not r["ok"] and (archivos / "b").exists()


# ── Notificaciones ────────────────────────────────────────────────────────────

class _Proceso:
    def __init__(self, codigo):
        self.codigo = codigo

    def wait(self, timeout):
        if self.codigo is None:
            raise subprocess.TimeoutExpired("powershell", timeout)
        return self.codigo


class TestNotificaciones:
    def test_el_script_es_powershell_valido(self):
        assert _errores_de_sintaxis(
            notifications._toast_script("⚠ PC Guardian — Prueba", "L'aviso \"de\" $hoy")) == 0

    @pytest.mark.parametrize("codigo,esperado", [(None, True), (0, True), (1, False)])
    def test_avisa_si_el_script_falla(self, monkeypatch, codigo, esperado):
        monkeypatch.setattr(notifications.subprocess, "Popen", lambda *a, **k: _Proceso(codigo))
        assert notifications.send_toast("t", "m", verify=True) is esperado


# ── Limpieza de temporales ────────────────────────────────────────────────────

class TestLimpiezaDeTemporales:
    @staticmethod
    def _crear(ruta: Path, dias: float, datos=b"x" * 10):
        ruta.parent.mkdir(parents=True, exist_ok=True)
        ruta.write_bytes(datos)
        t = time.time() - dias * 86400
        os.utime(ruta, (t, t))
        if ruta.parent.name != "temp":
            os.utime(ruta.parent, (t, t))

    @pytest.fixture
    def temp(self, tmp_path, monkeypatch):
        temp = tmp_path / "temp"
        temp.mkdir()
        # TEMP y TMP apuntan a la misma carpeta, como en cualquier Windows.
        monkeypatch.setattr(privacy, "_TEMP_DIRS", [str(temp), str(temp), ""])
        self._crear(temp / "viejo.tmp", 3)
        self._crear(temp / "nuevo.tmp", 0)
        self._crear(temp / "vieja" / "f", 3)
        self._crear(temp / "mixta" / "viejo", 3)
        self._crear(temp / "mixta" / "nuevo", 0)
        self._crear(temp / "_MEI123" / "templates" / "index.html", 3)
        os.utime(temp / "_MEI123", (time.time() - 3 * 86400,) * 2)
        monkeypatch.setattr(sys, "_MEIPASS", str(temp / "_MEI123"), raising=False)
        return temp

    def test_conserva_la_app_y_lo_reciente(self, temp):
        r = privacy.clean_temp()
        assert {p.name for p in temp.iterdir()} == {"nuevo.tmp", "mixta", "_MEI123"}
        assert (temp / "mixta" / "viejo").exists()
        assert (temp / "_MEI123" / "templates" / "index.html").exists()
        assert r["deleted_files"] == 2 and r["errors"] == 0

    def test_anuncia_justo_lo_que_borra(self, temp):
        info = privacy._scan_temp()
        assert (info["files"], info["bytes"]) == (2, 20)
        assert privacy.clean_temp()["deleted_files"] == info["files"]


# ── Controladores ─────────────────────────────────────────────────────────────

class TestIdDeDispositivo:
    @pytest.mark.parametrize("ident", [
        r"PCI\VEN_10DE&DEV_2684&SUBSYS_00000000&REV_A1\4&1&0&0008",
        r"SWD\WPDBUSENUM\_??_USBSTOR#DISK&VEN_X#1&0#{53F56307-B6BF}",
        r"ACPI\GENUINEINTEL_-_INTEL(R)_CORE(TM)_I7_@_3.60GHZ\_1",
        r"{8E7BD593-6E6C-4C52-86A6-77175494DD8E}\MSVHDHBA\1&3030E83&0&01",
        r"SWD\DAFUPNPPROVIDER\UUID:9009D088-0263",
    ])
    def test_acepta_ids_reales(self, ident):
        assert drivers._sanitize_device_id(ident) == ident

    @pytest.mark.parametrize("ident", ["", "/delete-driver oem1.inf", 'PCI\\X" /force', "a;b", "a|b"])
    def test_rechaza_lo_demas(self, ident):
        assert drivers._sanitize_device_id(ident) is None


# ── Frontend ──────────────────────────────────────────────────────────────────

class TestFrontend:
    JS = "\n".join(f.read_text(encoding="utf-8")
                   for f in sorted((RAIZ / "static" / "js").glob("*.js")))

    def test_los_onclick_no_meten_texto_a_mano_entre_comillas(self):
        """escHtml no escapa `\\`: 'PCI\\VEN' llegaba al servidor como 'PCIVEN'."""
        assert re.findall(r"""on\w+="[^"\n]*'\$\{escHtml\([^"\n]*""", self.JS) == []

    def test_toda_llamada_a_la_api_lleva_el_token(self):
        directas = re.findall(r"(?<![\w.])fetch\(.*", self.JS)
        assert len(directas) == 1, directas        # la de dentro de apiFetch
