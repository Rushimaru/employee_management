"""Stable Windows PC ID, hostname, and IPv4 detection."""

from __future__ import annotations

import hashlib
import socket
import sys
import uuid
from pathlib import Path
from typing import Any

from .config import get_app_data_dir


def get_machine_guid(app_dir: Path | None = None) -> str:
    """Return Windows MachineGuid from registry, or a persistent local UUID fallback."""
    if sys.platform == "win32":
        try:
            import winreg

            access = winreg.KEY_READ | getattr(winreg, "KEY_WOW64_64KEY", 0)
            with winreg.OpenKey(
                winreg.HKEY_LOCAL_MACHINE,
                r"SOFTWARE\Microsoft\Cryptography",
                0,
                access,
            ) as key:
                val, _ = winreg.QueryValueEx(key, "MachineGuid")
                if val and str(val).strip():
                    return str(val).strip()
        except Exception:
            pass

    base = app_dir or get_app_data_dir()
    fallback_file = base / ".machine_fallback_id"
    if fallback_file.exists():
        stored = fallback_file.read_text(encoding="utf-8").strip()
        if stored:
            return stored
    generated = f"{uuid.getnode()}-{uuid.uuid4()}"
    fallback_file.write_text(generated, encoding="utf-8")
    return generated


def get_pc_id(app_dir: Path | None = None) -> str:
    """Compute a stable, human-readable PC ID such as PC-A1B2C3D4E5F6."""
    guid = get_machine_guid(app_dir=app_dir)
    digest = hashlib.sha256(guid.encode("utf-8")).hexdigest()[:12].upper()
    return f"PC-{digest}"


def get_hostname() -> str:
    """Return the computer hostname."""
    try:
        return socket.gethostname()
    except Exception:
        return "UNKNOWN-HOST"


def local_ipv4() -> list[str]:
    """Return sorted non-loopback IPv4 addresses for this workstation."""
    ips: set[str] = set()
    try:
        for entry in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ip = entry[4][0]
            if ip and not ip.startswith("127.") and not ip.startswith("169.254."):
                ips.add(ip)
    except Exception:
        pass
    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.settimeout(0.5)
        sock.connect(("8.8.8.8", 80))
        ip = sock.getsockname()[0]
        sock.close()
        if ip and not ip.startswith("127."):
            ips.add(ip)
    except Exception:
        pass
    return sorted(ips)


def valid_ip(ip: str) -> bool:
    """Validate an IPv4 dotted-quad string."""
    parts = (ip or "").strip().split(".")
    if len(parts) != 4:
        return False
    try:
        return all(0 <= int(part) <= 255 for part in parts)
    except ValueError:
        return False


def collect_device_identity(app_dir: Path | None = None) -> dict[str, Any]:
    """Return current PC ID, hostname, and IPv4 summary."""
    ips = local_ipv4()
    return {
        "pc_id": get_pc_id(app_dir=app_dir),
        "hostname": get_hostname(),
        "ipv4_list": ips,
        "primary_ip": ips[0] if ips else "Unavailable",
    }
