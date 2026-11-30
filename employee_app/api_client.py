"""HTTPS API client for the Employee desktop application (pure stdlib urllib)."""

from __future__ import annotations

import json
import mimetypes
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path
from typing import Any


class ApiError(Exception):
    def __init__(self, message: str, status_code: int = 0) -> None:
        super().__init__(message)
        self.status_code = status_code


class EmployeeApiClient:
    """Communicates with the VPS TRIPOLY FastAPI backend over HTTP/HTTPS."""

    def __init__(self, base_url: str, device_token: str = "", timeout: float = 8.0) -> None:
        self.base_url = (base_url or "").strip().rstrip("/")
        self.device_token = device_token or ""
        self.timeout = timeout

    def set_base_url(self, base_url: str) -> None:
        self.base_url = (base_url or "").strip().rstrip("/")

    def set_token(self, token: str) -> None:
        self.device_token = token or ""

    def _request(
        self,
        method: str,
        path: str,
        json_body: dict[str, Any] | None = None,
        auth: bool = False,
        timeout: float | None = None,
    ) -> dict[str, Any]:
        if not self.base_url.startswith(("http://", "https://")):
            raise ApiError("Server URL is not configured (use https://...).")
        url = f"{self.base_url}{path}"
        headers = {"Accept": "application/json"}
        data: bytes | None = None
        if json_body is not None:
            data = json.dumps(json_body, ensure_ascii=False).encode("utf-8")
            headers["Content-Type"] = "application/json; charset=utf-8"
        if auth:
            if not self.device_token:
                raise ApiError("Device token missing.", status_code=401)
            headers["Authorization"] = f"Bearer {self.device_token}"

        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=timeout or self.timeout) as resp:
                raw = resp.read().decode("utf-8")
                return json.loads(raw) if raw else {}
        except urllib.error.HTTPError as ex:
            detail = ex.read().decode("utf-8", errors="replace")
            try:
                msg = json.loads(detail).get("detail", detail)
            except Exception:
                msg = detail or str(ex)
            raise ApiError(str(msg), status_code=ex.code) from ex
        except Exception as ex:
            raise ApiError(str(ex), status_code=0) from ex

    def health(self, timeout: float = 4.0) -> dict[str, Any]:
        return self._request("GET", "/health", timeout=timeout)

    def enroll(self, name: str, role: str, pc_id: str, hostname: str, ip: str) -> dict[str, Any]:
        return self._request(
            "POST",
            "/api/employee/enroll",
            json_body={"name": name, "role": role, "pc_id": pc_id, "hostname": hostname, "ip": ip},
        )

    def check_status(self, pc_id: str, claim_secret: str = "") -> dict[str, Any]:
        qs = urllib.parse.urlencode({"pc_id": pc_id, "claim_secret": claim_secret})
        return self._request("GET", f"/api/employee/status?{qs}")

    def fetch_policy(self) -> dict[str, Any]:
        return self._request("GET", "/api/employee/policy", auth=True)

    def sync_batch(self, payload: dict[str, Any], timeout: float | None = None) -> dict[str, Any]:
        return self._request("POST", "/api/employee/sync", json_body=payload, auth=True, timeout=timeout)

    def upload_screenshot(self, meta: dict[str, Any], file_path: Path) -> dict[str, Any]:
        if not self.base_url.startswith(("http://", "https://")):
            raise ApiError("Server URL is not configured.")
        if not self.device_token:
            raise ApiError("Device token missing.", status_code=401)
        if not file_path.is_file():
            raise ApiError(f"Screenshot file missing: {file_path}")

        boundary = f"----TripolyBoundary{uuid.uuid4().hex}"
        chunks: list[bytes] = []

        fields = {
            "screenshot_id": str(meta["screenshot_id"]),
            "work_date": str(meta["work_date"]),
            "project": str(meta.get("project", "")),
            "source": str(meta.get("source", "auto")),
            "captured_at": str(meta.get("captured_at", "")),
            "note": str(meta.get("note", "")),
        }
        for key, val in fields.items():
            chunks.append(f"--{boundary}\r\n".encode("ascii"))
            chunks.append(f'Content-Disposition: form-data; name="{key}"\r\n\r\n'.encode("utf-8"))
            chunks.append(f"{val}\r\n".encode("utf-8"))

        mime = mimetypes.guess_type(file_path.name)[0] or "image/jpeg"
        file_bytes = file_path.read_bytes()
        chunks.append(f"--{boundary}\r\n".encode("ascii"))
        chunks.append(
            f'Content-Disposition: form-data; name="file"; filename="{file_path.name}"\r\n'.encode("utf-8")
        )
        chunks.append(f"Content-Type: {mime}\r\n\r\n".encode("ascii"))
        chunks.append(file_bytes)
        chunks.append(b"\r\n")
        chunks.append(f"--{boundary}--\r\n".encode("ascii"))

        body = b"".join(chunks)
        req = urllib.request.Request(
            f"{self.base_url}/api/employee/screenshots/upload",
            data=body,
            headers={
                "Authorization": f"Bearer {self.device_token}",
                "Content-Type": f"multipart/form-data; boundary={boundary}",
                "Accept": "application/json",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=20.0) as resp:
                raw = resp.read().decode("utf-8")
                return json.loads(raw) if raw else {}
        except urllib.error.HTTPError as ex:
            detail = ex.read().decode("utf-8", errors="replace")
            raise ApiError(detail or str(ex), status_code=ex.code) from ex
        except Exception as ex:
            raise ApiError(str(ex), status_code=0) from ex
