from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.database import Base, engine
from app import models
from app.routers import backtest

Base.metadata.create_all(bind=engine)

app = FastAPI(title="LedgerBT API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(backtest.router)


@app.get("/health")
def health_check():
    return {"status": "ok"}