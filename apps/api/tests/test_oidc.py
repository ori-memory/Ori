import json
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from time import sleep
from uuid import uuid4

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
from ori_api.config import Settings, get_settings
from ori_api.main import create_app


class Issuer:
    def __init__(self) -> None:
        self.key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        self.kid = str(uuid4())
        self.url = ""

    def token(self, subject: str = "alice", **overrides: object) -> str:
        claims = {
            "sub": subject,
            "aud": "ori-api",
            "iss": self.url,
            "scp": "access_as_user",
            "exp": datetime.now(UTC) + timedelta(minutes=5),
            **overrides,
        }
        return jwt.encode(claims, self.key, algorithm="RS256", headers={"kid": self.kid})


@pytest.fixture
def issuer() -> Iterator[Issuer]:
    fixture = Issuer()

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            key = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(fixture.key.public_key()))
            body = json.dumps({"keys": [{**key, "kid": fixture.kid, "use": "sig"}]}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        fixture.url = f"http://127.0.0.1:{server.server_port}"
        thread = Thread(target=server.serve_forever)
        thread.start()
        try:
            yield fixture
        finally:
            server.shutdown()
            thread.join()


def test_oidc_protects_api_and_streams(issuer: Issuer, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ORI_AUTH_PROVIDER", "oidc")
    monkeypatch.setenv("ORI_OIDC_ISSUER", issuer.url)
    monkeypatch.setenv("ORI_OIDC_JWKS_URL", f"{issuer.url}/keys")
    monkeypatch.setenv("ORI_OIDC_AUDIENCE", "ori-api")
    get_settings.cache_clear()
    try:
        with TestClient(create_app()) as client:
            path = "/v1/conversations"
            assert client.get(path, headers={"X-Dev-User": "alice"}).status_code == 401
            headers = {"Authorization": f"Bearer {issuer.token()}"}
            created = client.post(path, headers=headers, json={"title": "Test"})
            assert created.status_code == 201
            item = f"{path}/{created.json()['id']}"
            turn = client.post(
                f"{item}/turns",
                headers={**headers, "Idempotency-Key": str(uuid4())},
                json={"content": "hello"},
            )
            assert turn.status_code == 202
            stream = f"/v1/turns/{turn.json()['id']}/events"
            assert "turn.completed" in client.get(stream, headers=headers).text
            bob = {"Authorization": f"Bearer {issuer.token('bob')}", "X-Dev-User": "alice"}
            assert client.get(item, headers=bob).status_code == 404
            assert client.get(stream, headers=bob).status_code == 404
            for overrides, expected in [
                ({"iss": "https://wrong.example"}, 401),
                ({"aud": "wrong"}, 401),
                ({"exp": 1}, 401),
                ({"nbf": datetime.now(UTC) + timedelta(minutes=10)}, 401),
                ({"scp": "openid"}, 403),
            ]:
                token = issuer.token(**overrides)
                assert (
                    client.get(path, headers={"Authorization": f"Bearer {token}"}).status_code
                    == expected
                )
            unsigned = jwt.encode({"sub": "alice"}, key="", algorithm="none")
            assert (
                client.get(path, headers={"Authorization": f"Bearer {unsigned}"}).status_code == 401
            )
            old_headers = headers
            issuer.key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
            # A token signed by a different key under the old ID must fail.
            invalid = {"Authorization": f"Bearer {issuer.token()}"}
            assert client.get(path, headers=invalid).status_code == 401
            issuer.kid = str(uuid4())
            sleep(1.05)
            rotated = {"Authorization": f"Bearer {issuer.token()}"}
            assert client.get(item, headers=rotated).status_code == 200
            assert client.get(item, headers=old_headers).status_code == 401
    finally:
        get_settings.cache_clear()


def test_production_configuration_fails_closed() -> None:
    with pytest.raises(ValueError, match="OIDC authentication"):
        Settings(_env_file=None, env="production").validate_runtime()
    with pytest.raises(ValueError, match="trusted OIDC"):
        Settings(
            _env_file=None,
            env="production",
            auth_provider="oidc",
            oidc_issuer="http://127.0.0.1",
            oidc_jwks_url="http://127.0.0.1/keys",
        ).validate_runtime()
    with pytest.raises(ValueError, match="Gemini API key"):
        Settings(
            _env_file=None,
            env="production",
            auth_provider="oidc",
            oidc_audience="ori",
            oidc_issuer="https://id.example.com",
            oidc_jwks_url="https://id.example.com/keys",
        ).validate_runtime()
