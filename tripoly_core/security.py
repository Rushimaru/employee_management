"""Password hashing, token generation, and HMAC token signing."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import time
from typing import Any


def hash_password(password: str) -> dict[str, str]:
    """Hash a password with PBKDF2-HMAC-SHA256 and a random 16-byte salt."""
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 180000).hex()
    return {"salt": salt, "hash": digest}


def verify_password(password: str, record: dict[str, Any] | None) -> bool:
    """Verify a password against a stored {salt, hash} dictionary."""
    if not record or not record.get("salt") or not record.get("hash"):
        return False
    got = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        str(record["salt"]).encode("utf-8"),
        180000,
    ).hex()
    return hmac.compare_digest(got, str(record["hash"]))


def generate_token(num_bytes: int = 32) -> str:
    """Generate a URL-safe random bearer token."""
    return secrets.token_urlsafe(num_bytes)


def hash_token(token: str) -> str:
    """Return SHA-256 hex digest for storing device tokens safely in MongoDB."""
    return hashlib.sha256((token or "").encode("utf-8")).hexdigest()


def verify_token_hash(token: str, expected_hash: str) -> bool:
    if not token or not expected_hash:
        return False
    return hmac.compare_digest(hash_token(token), expected_hash)


def sign_admin_jwt(payload: dict[str, Any], secret: str, ttl_seconds: int = 86400) -> str:
    """Create a compact HMAC-SHA256 signed bearer token (no external JWT dependency)."""
    body = dict(payload)
    body["exp"] = int(time.time()) + ttl_seconds
    header_b64 = base64.urlsafe_b64encode(b'{"alg":"HS256","typ":"JWT"}').decode("ascii").rstrip("=")
    payload_b64 = (
        base64.urlsafe_b64encode(json.dumps(body, separators=(",", ":")).encode("utf-8"))
        .decode("ascii")
        .rstrip("=")
    )
    signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
    sig = hmac.new(secret.encode("utf-8"), signing_input, hashlib.sha256).digest()
    sig_b64 = base64.urlsafe_b64encode(sig).decode("ascii").rstrip("=")
    return f"{header_b64}.{payload_b64}.{sig_b64}"


def verify_admin_jwt(token: str, secret: str) -> dict[str, Any] | None:
    """Verify and decode a token created by sign_admin_jwt."""
    try:
        parts = (token or "").split(".")
        if len(parts) != 3:
            return None
        header_b64, payload_b64, sig_b64 = parts
        signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
        expected_sig = hmac.new(secret.encode("utf-8"), signing_input, hashlib.sha256).digest()
        padded_sig = sig_b64 + "=" * (-len(sig_b64) % 4)
        got_sig = base64.urlsafe_b64decode(padded_sig.encode("ascii"))
        if not hmac.compare_digest(got_sig, expected_sig):
            return None
        padded_payload = payload_b64 + "=" * (-len(payload_b64) % 4)
        data = json.loads(base64.urlsafe_b64decode(padded_payload.encode("ascii")).decode("utf-8"))
        if int(data.get("exp", 0)) < int(time.time()):
            return None
        return data
    except Exception:
        return None
