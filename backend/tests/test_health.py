from fastapi.testclient import TestClient

from app.main import app


def test_health():
    r = TestClient(app).get("/health")
    assert r.status_code == 200
    date = r.json()
    assert date["status"] == "ok"
    assert date["camere"] == ["hol", "living", "bucatarie", "baie", "dormitor"]
