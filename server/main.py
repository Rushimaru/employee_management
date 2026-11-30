"""FastAPI application exposing Employee sync and Admin management endpoints."""

from __future__ import annotations

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.responses import FileResponse

from .config import ServerConfig
from .db import MongoDatabase
from .models import (
    AdminChangePasswordRequest,
    AdminLoginRequest,
    AdminSetupRequest,
    EmployeeApproveRequest,
    EmployeeUpdateRequest,
    EnrollRequest,
    PolicyPayload,
    SyncBatchRequest,
    WorkRecordItem,
)
from .service import TripolyService


def create_app(service: TripolyService | None = None) -> FastAPI:
    if service is None:
        cfg = ServerConfig.from_env()
        db = MongoDatabase(cfg.mongo_uri, cfg.mongo_db)
        service = TripolyService(db, cfg.storage_root, cfg.secret_key)

    app = FastAPI(title="TRIPOLY Employee Management API", version="2.0.0")
    app.state.service = service

    def _extract_bearer(authorization: str | None) -> str:
        if not authorization or not authorization.lower().startswith("bearer "):
            raise HTTPException(status_code=401, detail="Missing bearer token.")
        return authorization.split(" ", 1)[1].strip()

    def require_admin(authorization: str | None = Header(default=None)) -> None:
        token = _extract_bearer(authorization)
        if not service.verify_admin_bearer(token):
            raise HTTPException(status_code=401, detail="Invalid or expired Admin token.")

    def require_device(authorization: str | None = Header(default=None)) -> dict:
        token = _extract_bearer(authorization)
        try:
            return service.authenticate_device(token)
        except PermissionError as ex:
            raise HTTPException(status_code=401, detail=str(ex)) from ex

    @app.get("/health")
    def health() -> dict:
        return {"status": "ok", "admin_configured": service.is_admin_configured()}

    # ---- Employee endpoints ----

    @app.post("/api/employee/enroll")
    def employee_enroll(req: EnrollRequest) -> dict:
        try:
            return service.enroll_employee(req.name, req.role, req.pc_id, req.hostname, req.ip)
        except ValueError as ex:
            raise HTTPException(status_code=409, detail=str(ex)) from ex

    @app.get("/api/employee/status")
    def employee_status(pc_id: str, claim_secret: str = "") -> dict:
        return service.check_enrollment_status(pc_id, claim_secret)

    @app.get("/api/employee/policy")
    def employee_policy(emp: dict = Depends(require_device)) -> dict:
        return service.get_effective_policy(emp)

    @app.post("/api/employee/sync")
    def employee_sync(req: SyncBatchRequest, emp: dict = Depends(require_device)) -> dict:
        return service.sync_employee_batch(emp, req.model_dump())

    @app.post("/api/employee/screenshots/upload")
    async def employee_upload_screenshot(
        screenshot_id: str = Form(...),
        work_date: str = Form(...),
        project: str = Form(""),
        source: str = Form("auto"),
        captured_at: str = Form(""),
        note: str = Form(""),
        file: UploadFile = File(...),
        emp: dict = Depends(require_device),
    ) -> dict:
        data = await file.read()
        if not data:
            raise HTTPException(status_code=400, detail="Empty screenshot file.")
        return service.save_screenshot(
            emp=emp,
            screenshot_id=screenshot_id,
            work_date=work_date,
            project=project,
            source=source,
            captured_at=captured_at,
            note=note,
            original_filename=file.filename or f"{screenshot_id}.jpg",
            file_bytes=data,
        )

    @app.get("/api/employee/my-data")
    def employee_my_data(emp: dict = Depends(require_device)) -> dict:
        emp_id = emp["employee_id"]
        return {
            "employee": {"employee_id": emp_id, "name": emp["name"], "role": emp.get("role", "")},
            "policy": service.get_effective_policy(emp),
            "sessions": service.list_sessions(employee_id=emp_id)[:30],
            "work_records": service.list_work_records(employee_id=emp_id)[:30],
            "screenshots": service.list_screenshots(employee_id=emp_id)[:50],
        }

    # ---- Admin endpoints ----

    @app.post("/api/admin/setup")
    def admin_setup(req: AdminSetupRequest) -> dict:
        try:
            token = service.setup_admin(req.password)
            return {"token": token}
        except ValueError as ex:
            raise HTTPException(status_code=409, detail=str(ex)) from ex

    @app.post("/api/admin/login")
    def admin_login(req: AdminLoginRequest) -> dict:
        try:
            token = service.login_admin(req.password)
            return {"token": token}
        except PermissionError as ex:
            raise HTTPException(status_code=401, detail=str(ex)) from ex

    @app.post("/api/admin/change-password", dependencies=[Depends(require_admin)])
    def admin_change_password(req: AdminChangePasswordRequest) -> dict:
        service.change_admin_password(req.new_password)
        return {"ok": True}

    @app.get("/api/admin/requests", dependencies=[Depends(require_admin)])
    def admin_list_requests(status: str | None = None) -> dict:
        return {"employees": service.list_employees(status_filter=status)}

    @app.post("/api/admin/requests/{employee_id}/approve", dependencies=[Depends(require_admin)])
    def admin_approve(employee_id: str, req: EmployeeApproveRequest | None = None) -> dict:
        try:
            override = req.policy_override.model_dump() if (req and req.policy_override) else None
            return service.approve_employee(employee_id, role=(req.role if req else None), policy_override=override)
        except KeyError as ex:
            raise HTTPException(status_code=404, detail=str(ex)) from ex

    @app.post("/api/admin/requests/{employee_id}/reject", dependencies=[Depends(require_admin)])
    def admin_reject(employee_id: str, mode: str = "rejected") -> dict:
        try:
            return service.reject_employee(employee_id, reason=mode)
        except KeyError as ex:
            raise HTTPException(status_code=404, detail=str(ex)) from ex

    @app.put("/api/admin/employees/{employee_id}", dependencies=[Depends(require_admin)])
    def admin_update_employee(employee_id: str, req: EmployeeUpdateRequest) -> dict:
        try:
            payload = req.model_dump()
            if req.policy_override is not None:
                payload["policy_override"] = req.policy_override.model_dump()
            return service.update_employee(employee_id, payload)
        except KeyError as ex:
            raise HTTPException(status_code=404, detail=str(ex)) from ex

    @app.get("/api/admin/policy", dependencies=[Depends(require_admin)])
    def admin_get_policy() -> dict:
        return service.get_global_policy()

    @app.put("/api/admin/policy", dependencies=[Depends(require_admin)])
    def admin_set_policy(req: PolicyPayload) -> dict:
        return service.update_global_policy(req.model_dump())

    @app.get("/api/admin/sessions", dependencies=[Depends(require_admin)])
    def admin_sessions(work_date: str | None = None, employee_id: str | None = None) -> dict:
        return {"sessions": service.list_sessions(work_date=work_date, employee_id=employee_id)}

    @app.get("/api/admin/activity", dependencies=[Depends(require_admin)])
    def admin_activity(work_date: str | None = None, employee_id: str | None = None) -> dict:
        return {"activity": service.list_activity(work_date=work_date, employee_id=employee_id)}

    @app.get("/api/admin/records", dependencies=[Depends(require_admin)])
    def admin_records(work_date: str | None = None, employee_id: str | None = None) -> dict:
        return {"records": service.list_work_records(work_date=work_date, employee_id=employee_id)}

    @app.post("/api/admin/records/{employee_id}", dependencies=[Depends(require_admin)])
    def admin_add_or_edit_record(employee_id: str, req: WorkRecordItem) -> dict:
        try:
            return service.admin_upsert_work_record(employee_id, req.model_dump())
        except KeyError as ex:
            raise HTTPException(status_code=404, detail=str(ex)) from ex

    @app.get("/api/admin/screenshots", dependencies=[Depends(require_admin)])
    def admin_screenshots(work_date: str | None = None, employee_id: str | None = None) -> dict:
        return {"screenshots": service.list_screenshots(work_date=work_date, employee_id=employee_id)}

    @app.get("/api/admin/screenshots/{screenshot_id}/image", dependencies=[Depends(require_admin)])
    def admin_screenshot_image(screenshot_id: str):
        path = service.get_screenshot_path(screenshot_id)
        if not path or not path.is_file():
            raise HTTPException(status_code=404, detail="Screenshot file not found.")
        return FileResponse(str(path))

    @app.delete("/api/admin/screenshots/{screenshot_id}", dependencies=[Depends(require_admin)])
    def admin_delete_screenshot(screenshot_id: str) -> dict:
        if not service.delete_screenshot(screenshot_id):
            raise HTTPException(status_code=404, detail="Screenshot not found.")
        return {"ok": True}

    @app.get("/api/admin/export-bundle", dependencies=[Depends(require_admin)])
    def admin_export_bundle(employee_id: str | None = None) -> dict:
        return service.get_export_bundle(employee_id=employee_id)

    return app


def get_asgi_app() -> FastAPI:
    return create_app()
