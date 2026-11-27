from fastapi import APIRouter
from pydantic import BaseModel
from uuid import uuid4

router = APIRouter()
_alerts = {}

class AlertIn(BaseModel):
    symbol: str
    price: float

@router.get("/alerts")
def list_alerts(symbol: str):
    return {"alerts": [a for a in _alerts.values() if a["symbol"] == symbol]}

@router.post("/alerts")
def add_alert(payload: AlertIn):
    aid = str(uuid4())
    _alerts[aid] = {"id": aid, "symbol": payload.symbol, "price": payload.price}
    return _alerts[aid]

@router.delete("/alerts/{aid}")
def del_alert(aid: str):
    _alerts.pop(aid, None)
    return {"ok": True}