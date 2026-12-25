"""Genera dist/PCGuardian.exe. Lo usan COMPILAR_EXE.bat y GitHub Actions."""
import os
import subprocess
import sys

from analyzer._version import version_info_file

RAIZ = os.path.dirname(os.path.abspath(__file__))

OCULTOS = ("analyzer.hardware", "analyzer.startup", "analyzer.security",
           "analyzer.drivers", "analyzer.updates", "analyzer.protection",
           "analyzer.network", "analyzer.maintenance", "winreg", "psutil", "flask")


def argumentos() -> list[str]:
    args = [sys.executable, "-m", "PyInstaller", "--noconfirm", "--onefile",
            "--windowed", "--name", "PCGuardian",
            "--version-file", "version_info.txt",
            "--add-data", "templates;templates",
            "--add-data", "static;static"]
    for modulo in OCULTOS:
        args += ["--hidden-import", modulo]
    return args + ["app.py"]


if __name__ == "__main__":
    os.chdir(RAIZ)
    with open("version_info.txt", "w", encoding="utf-8") as fichero:
        fichero.write(version_info_file())
    sys.exit(subprocess.call(argumentos()))
