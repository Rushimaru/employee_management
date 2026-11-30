"""MongoDB connection wrapper and in-memory collection adapter for testing."""

from __future__ import annotations

import copy
from typing import Any


class MongoDatabase:
    """Production MongoDB adapter backed by pymongo."""

    def __init__(self, mongo_uri: str, db_name: str) -> None:
        from pymongo import ASCENDING, MongoClient

        self.client = MongoClient(mongo_uri, serverSelectionTimeoutMS=5000)
        self.db = self.client[db_name]
        self.employees = self.db["employees"]
        self.settings = self.db["settings"]
        self.admin_auth = self.db["admin_auth"]
        self.sessions = self.db["sessions"]
        self.activity_daily = self.db["activity_daily"]
        self.work_records = self.db["work_records"]
        self.work_screenshots = self.db["work_screenshots"]

        self.employees.create_index([("employee_id", ASCENDING)], unique=True)
        self.employees.create_index([("pc_id", ASCENDING)], unique=True)
        self.sessions.create_index([("session_id", ASCENDING)], unique=True)
        self.sessions.create_index([("employee_id", ASCENDING), ("work_date", ASCENDING)])
        self.activity_daily.create_index([("employee_id", ASCENDING), ("work_date", ASCENDING)], unique=True)
        self.work_records.create_index([("record_id", ASCENDING)], unique=True)
        self.work_records.create_index([("employee_id", ASCENDING), ("work_date", ASCENDING)], unique=True)
        self.work_screenshots.create_index([("screenshot_id", ASCENDING)], unique=True)
        self.work_screenshots.create_index([("employee_id", ASCENDING), ("work_date", ASCENDING)])


class _InMemoryCursor:
    def __init__(self, docs: list[dict[str, Any]]) -> None:
        self._docs = docs

    def sort(self, key_or_list, direction: int = 1) -> "_InMemoryCursor":
        if isinstance(key_or_list, list):
            for key, dir_val in reversed(key_or_list):
                self._docs.sort(key=lambda d: str(d.get(key, "")), reverse=(dir_val < 0))
        else:
            self._docs.sort(key=lambda d: str(d.get(key_or_list, "")), reverse=(direction < 0))
        return self

    def limit(self, count: int) -> "_InMemoryCursor":
        self._docs = self._docs[:count]
        return self

    def __iter__(self):
        return iter(self._docs)


class InMemoryCollection:
    """Minimal MongoDB-compatible collection for unit and offline integration tests."""

    def __init__(self) -> None:
        self._docs: list[dict[str, Any]] = []

    def create_index(self, *args, **kwargs) -> None:
        return None

    @staticmethod
    def _matches(doc: dict[str, Any], query: dict[str, Any]) -> bool:
        for k, v in (query or {}).items():
            if isinstance(v, dict) and "$ne" in v:
                if doc.get(k) == v["$ne"]:
                    return False
            elif doc.get(k) != v:
                return False
        return True

    def find_one(self, query: dict[str, Any], projection: dict[str, int] | None = None) -> dict[str, Any] | None:
        for d in self._docs:
            if self._matches(d, query):
                return self._project(copy.deepcopy(d), projection)
        return None

    def find(self, query: dict[str, Any] | None = None, projection: dict[str, int] | None = None) -> _InMemoryCursor:
        matched = [
            self._project(copy.deepcopy(d), projection)
            for d in self._docs
            if self._matches(d, query or {})
        ]
        return _InMemoryCursor(matched)

    @staticmethod
    def _project(doc: dict[str, Any], projection: dict[str, int] | None) -> dict[str, Any]:
        if projection and projection.get("_id") == 0:
            doc.pop("_id", None)
        return doc

    def insert_one(self, doc: dict[str, Any]) -> None:
        self._docs.append(copy.deepcopy(doc))

    def update_one(self, query: dict[str, Any], update: dict[str, Any], upsert: bool = False) -> None:
        target = None
        for d in self._docs:
            if self._matches(d, query):
                target = d
                break
        if target is None:
            if not upsert:
                return
            target = copy.deepcopy(query)
            if "$setOnInsert" in update:
                target.update(copy.deepcopy(update["$setOnInsert"]))
            self._docs.append(target)
        if "$set" in update:
            target.update(copy.deepcopy(update["$set"]))

    def delete_one(self, query: dict[str, Any]) -> int:
        for idx, d in enumerate(self._docs):
            if self._matches(d, query):
                self._docs.pop(idx)
                return 1
        return 0


class InMemoryMongoDatabase:
    """Drop-in replacement for MongoDatabase in automated tests."""

    def __init__(self) -> None:
        self.employees = InMemoryCollection()
        self.settings = InMemoryCollection()
        self.admin_auth = InMemoryCollection()
        self.sessions = InMemoryCollection()
        self.activity_daily = InMemoryCollection()
        self.work_records = InMemoryCollection()
        self.work_screenshots = InMemoryCollection()
