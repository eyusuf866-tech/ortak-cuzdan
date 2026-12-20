import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api import admin, ai_routes, alerts, auth, branch, dashboard, exams, guidance, imports, org, reports_routes, students, users
from app.core.config import get_settings

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("pusula")

_s = get_settings()
if _s.environment == "production":
    # Üretimde varsayılan gizli bilgilerle çalışmayı reddet (değerler loga yazılmaz).
    _defaults = {"PUSULA_SECRET_KEY": _s.secret_key == "degistirin-bu-anahtar-uretimde-kullanilmamali" or len(_s.secret_key) < 32,
                 "PUSULA_ADMIN_PASSWORD": _s.admin_password == "Pusula2026!"}
    _bad = [k for k, v in _defaults.items() if v]
    if _bad:
        raise RuntimeError("Üretim ortamında şu ayarlar varsayılan/zayıf: " + ", ".join(_bad) + ". .env dosyasında değiştirin.")

app = FastAPI(title="PUSULA API", description="Akademik Gelişim ve Rehberlik Sistemi", version="1.0.0", root_path="")
app.add_middleware(CORSMiddleware, allow_origins=[o.strip() for o in get_settings().cors_origins.split(",") if o.strip()],
                   allow_credentials=True, allow_methods=["*"], allow_headers=["*"])


@app.middleware("http")
async def security_headers(request: Request, call_next):
    resp = await call_next(request)
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["X-Frame-Options"] = "SAMEORIGIN"
    resp.headers["Referrer-Policy"] = "same-origin"
    return resp


@app.exception_handler(RequestValidationError)
async def validation_handler(request: Request, exc: RequestValidationError):
    # İstek gövdesi loglara yazılmaz (kişisel veri içerebilir)
    errs = [{"field": ".".join(str(x) for x in e["loc"][1:]), "message": e["msg"]} for e in exc.errors()]
    return JSONResponse(status_code=422, content={"detail": "Gönderilen bilgiler geçersiz.", "errors": errs})


@app.exception_handler(Exception)
async def unhandled(request: Request, exc: Exception):
    log.exception("Beklenmeyen hata: %s %s", request.method, request.url.path)
    return JSONResponse(status_code=500, content={"detail": "Beklenmeyen bir hata oluştu."})


for r in (auth, org, users, imports, students, exams, dashboard, alerts, guidance, branch, ai_routes, reports_routes, admin):
    app.include_router(r.router, prefix="/api")


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/version")
def version():
    """Giriş gerektirmez: sitenin güncel olup olmadığını görmek için sürüm numarası."""
    s = get_settings()
    return {"version": s.version or None, "commit": s.commit or None, "date": s.release_date or None}
