"""API Gateway (HTTP API) -> the same FastAPI app the laptop runs."""
from mangum import Mangum

from .dev_server import app

_mangum = Mangum(app, lifespan="off")


def handler(event, context):
    if event.get("warm"):   # EventBridge keep-warm ping: OR-Tools import makes cold starts ~15 s
        return "warm"
    return _mangum(event, context)
