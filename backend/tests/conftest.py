"""Run API tests against an isolated SQLite file."""
import atexit
import os
from pathlib import Path

_test_data = Path(__file__).parent / ".test-data"
_test_data.mkdir(exist_ok=True)
_database = _test_data / "trade.sqlite3"
_database.unlink(missing_ok=True)
atexit.register(lambda: _database.unlink(missing_ok=True))
os.environ["TRADE_DATA_DIR"] = str(_test_data)
