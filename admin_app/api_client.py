"""HTTPS API client for the TRIPOLY Admin desktop dashboard (pure stdlib urllib)."""

from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request
from typing import Any


class AdminApiError(Exception):
    def __init__(self, message: str, status_code: int = 0) -> None:
        super().__init__(message)
        self.status_code = status_code


class AdminApiClient:
    """Communicates with the VPS TRIPOLY FastAPI backend using Admin bearer auth."""

    def __init__(self, base_url: str, token: str = "", timeout: float = 10.0) -> None:
        self.base_url = (base_url or "").strip().rstrip("/")
        self.token = token or ""
        self.timeout = timeout

    def set_base_url(self, base_url: str) -> None:
        self.base_url = (base_url or "").strip().rstrip("/")

    def set_token(self, token: str) -> None:
        self.token = token or ""

    def _request(
        self,
        method: str,
        path: str,
        json_body: dict[str, Any] | None = None,
        auth: bool = True,
    ) -> Any:
        if not self.base_url.startswith(("http://", "https://")):
            raise AdminApiError("Server URL must start with http:// or https://")
        url = f"{self.base_url}{path}"
        headers = {"Accept": "application/json"}
        data: bytes | None = None
        if json_body is not None:
            data = json.dumps(json_body, ensure_ascii=False).encode("utf-8")
            headers["Content-Type"] = "application/json; charset=utf-8"
        if auth:
            if not self.token:
                raise AdminApiError("Admin login required.", status_code=401)
            headers["Authorization"] = f"Bearer {self.token}"

        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                raw = resp.read()
                return json.loads(raw.decode("utf-8")) if raw else {}
        except urllib.error.HTTPError as ex:
            detail = ex.read().decode("utf-8", errors="replace")
            try:
                msg = json.loads(detail).get("detail", detail)
            except Exception:
                msg = detail or str(ex)
            raise AdminApiError(str(msg), status_code=ex.code) from ex
        except Exception as ex:
            raise AdminApiError(str(ex), status_code=0) from ex

    def health(self) -> dict[str, Any]:
        return self._request("GET", "/health", auth=False)

    def setup_admin(self, password: str) -> dict[str, Any]:
        return self._request("POST", "/api/admin/setup", json_body={"password": password}, auth=False)

    def login_admin(self, password: str) -> dict[str, Any]:
        return self._request("POST", "/api/admin/login", json_body={"password": password}, auth=False)

    def change_password(self, new_password: str) -> dict[str, Any]:
        return self._request("POST", "/api/admin/change-password", json_body={"new_password": new_password})

    def list_employees(self, status: str | None = None) -> list[dict[str, Any]]:
        qs = f"?{urllib.parse.urlencode({'status': status})}" if status else ""
        return self._request("GET", f"/api/admin/requests{qs}").get("employees", [])

    def approve_employee(
        self, employee_id: str, role: str | None = None, policy_override: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        body = {"role": role, "policy_override": policy_override}
        return self._request("POST", f"/api/admin/requests/{employee_id}/approve", json_body=body)

    def reject_employee(self, employee_id: str, mode: str = "rejected") -> dict[str, Any]:
        qs = urllib.parse.urlencode({"mode": mode})
        return self._request("POST", f"/api/admin/requests/{employee_id}/reject?{qs}")

    def update_employee(self, employee_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        return self._request("PUT", f"/api/admin/employees/{employee_id}", json_body=payload)

    def get_policy(self) -> dict[str, Any]:
        return self._request("GET", "/api/admin/policy")

    def save_policy(self, payload: dict[str, Any]) -> dict[str, Any]:
        return self._request("PUT", "/api/admin/policy", json_body=payload)

    def list_sessions(self, work_date: str | None = None, employee_id: str | None = None) -> list[dict[str, Any]]:
        params = {k: v for k, v in [("work_date", work_date), ("employee_id", employee_id)] if v}
        qs = f"?{urllib.parse.urlencode(params)}" if params else ""
        return self._request("GET", f"/api/admin/sessions{qs}").get("sessions", [])

    def list_records(self, work_date: str | None = None, employee_id: str | None = None) -> list[dict[str, Any]]:
        params = {k: v for k, v in [("work_date", work_date), ("employee_id", employee_id)] if v}
        qs = f"?{urllib.parse.urlencode(params)}" if params else ""
        return self._request("GET", f"/api/admin/records{qs}").get("records", [])

    def upsert_record(self, employee_id: str, record: dict[str, Any]) -> dict[str, Any]:
        return self._request("POST", f"/api/admin/records/{employee_id}", json_body=record)

    def list_screenshots(self, work_date: str | None = None, employee_id: str | None = None) -> list[dict[str, Any]]:
        params = {k: v for k, v in [("work_date", work_date), ("employee_id", employee_id)] if v}
        qs = f"?{urllib.parse.urlencode(params)}" if params else ""
        return self._request("GET", f"/api/admin/screenshots{qs}").get("screenshots", [])

    def fetch_screenshot_bytes(self, screenshot_id: str) -> bytes:
        url = f"{self.base_url}/api/admin/screenshots/{screenshot_id}/image"
        req = urllib.request.Request(url, headers={"Authorization": f"Bearer {self.token}"}, method="GET")
        try:
            with urllib.request.urlopen(req, timeout=20.0) as resp:
                return resp.read()
        except urllib.error.HTTPError as ex:
            raise AdminApiError(f"Failed to fetch image ({ex.code})", status_code=ex.code) from ex
        except Exception as ex:
            raise AdminApiError(str(ex), status_code=0) from ex

    def delete_screenshot(self, screenshot_id: str) -> dict[str, Any]:
        return self._request("DELETE", f"/api/admin/screenshots/{screenshot_id}")

    def export_bundle(self, employee_id: str | None = None) -> dict[str, Any]:
        qs = f"?{urllib.parse.urlencode({'employee_id': employee_id})}" if employee_id else ""
        return self._request("GET", f"/api/admin/export-bundle{qs}")
