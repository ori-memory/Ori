"""Loopback OAuth issuer for the native Playwright identity flow."""

import os
from base64 import urlsafe_b64encode
from hashlib import sha256
from time import time
from urllib.parse import parse_qs, urlencode
from uuid import uuid4

import jwt
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, RedirectResponse

if os.environ.get("ORI_ENV") != "test":
    raise RuntimeError("The test issuer requires ORI_ENV=test.")

ISSUER = "http://127.0.0.1:43102"
WEB = "http://127.0.0.1:43100"
CLIENT = "ori-browser-test"
AUDIENCE = "ori-api-test"
KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
KID = uuid4().hex
codes: dict[str, tuple[str, float, dict[str, str]]] = {}
app = FastAPI()
app.add_middleware(CORSMiddleware, allow_origins=[WEB], allow_methods=["POST", "GET"])


@app.get("/.well-known/openid-configuration")
def metadata() -> dict[str, object]:
    return {
        "issuer": ISSUER,
        "authorization_endpoint": f"{ISSUER}/authorize",
        "token_endpoint": f"{ISSUER}/token",
        "jwks_uri": f"{ISSUER}/keys",
        "end_session_endpoint": f"{ISSUER}/logout",
        "id_token_signing_alg_values_supported": ["RS256"],
        "response_types_supported": ["code"],
        "code_challenge_methods_supported": ["S256"],
        "token_endpoint_auth_methods_supported": ["none"],
        "subject_types_supported": ["public"],
    }


@app.get("/keys")
def keys() -> dict[str, object]:
    return {
        "keys": [{**jwt.algorithms.RSAAlgorithm.to_jwk(KEY.public_key(), as_dict=True), "kid": KID}]
    }


@app.get("/authorize", response_class=HTMLResponse)
def authorize(request: Request) -> str:
    query = dict(request.query_params)
    if (
        query.get("redirect_uri") != f"{WEB}/"
        or query.get("client_id") != CLIENT
        or query.get("response_type") != "code"
        or query.get("code_challenge_method") != "S256"
        or not query.get("code_challenge")
        or not query.get("state")
    ):
        raise HTTPException(400)
    flow = uuid4().hex
    codes[flow] = ("", time() + 60, query)
    return (
        "<h1>ORI test identity</h1>"
        f'<p><a href="/approve?flow={flow}&amp;user=alice">Sign in as Alice</a></p>'
        f'<p><a href="/approve?flow={flow}&amp;user=bob">Sign in as Bob</a></p>'
    )


@app.get("/approve")
def approve(flow: str, user: str) -> RedirectResponse:
    entry = codes.pop(flow, None)
    if entry is None or entry[0] or entry[1] < time() or user not in {"alice", "bob"}:
        raise HTTPException(400)
    code = uuid4().hex
    codes[code] = (user, time() + 60, entry[2])
    return RedirectResponse(f"{WEB}/?{urlencode({'code': code, 'state': entry[2]['state']})}")


@app.post("/token")
async def token(request: Request) -> dict[str, object]:
    form = {key: value[0] for key, value in parse_qs((await request.body()).decode()).items()}
    entry = codes.pop(form.get("code", ""), None)
    verifier = form.get("code_verifier", "")
    challenge = urlsafe_b64encode(sha256(verifier.encode()).digest()).decode().rstrip("=")
    if (
        entry is None
        or not entry[0]
        or entry[1] < time()
        or form.get("grant_type") != "authorization_code"
        or form.get("redirect_uri") != f"{WEB}/"
        or form.get("client_id") != CLIENT
        or entry[2]["code_challenge"] != challenge
    ):
        raise HTTPException(400)
    base = {"iss": ISSUER, "sub": entry[0], "iat": int(time()), "exp": int(time()) + 300}
    identity = {**base, "aud": CLIENT, "name": entry[0]}
    if "nonce" in entry[2]:
        identity["nonce"] = entry[2]["nonce"]
    return {
        "token_type": "Bearer",
        "expires_in": 300,
        "scope": "openid profile access_as_user",
        "access_token": jwt.encode(
            {**base, "aud": AUDIENCE, "scp": "access_as_user"}, KEY, "RS256", headers={"kid": KID}
        ),
        "id_token": jwt.encode(identity, KEY, "RS256", headers={"kid": KID}),
    }


@app.get("/logout")
def logout() -> RedirectResponse:
    return RedirectResponse(WEB)
