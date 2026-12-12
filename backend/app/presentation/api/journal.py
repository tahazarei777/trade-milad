from __future__ import annotations

import base64
import binascii
import hashlib
import re
import zipfile
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from io import BytesIO
from pathlib import Path
from typing import Annotated, Any, Literal

from datetime import timezone
import sqlite3
from fastapi import APIRouter, File, HTTPException, Query, Response, UploadFile
from openpyxl import load_workbook
from piccolo.engine.sqlite import TransactionType
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from app.infrastructure.persistence.database import DB, decode_datetime, decode_json
from app.infrastructure.persistence.models import JournalImportBatch, JournalTrade

router = APIRouter(prefix="/api/journal", tags=["journal"])

MAX_FILE_BYTES = 10 * 1024 * 1024
MAX_DATA_ROWS = 5_000
MAX_IMAGE_BYTES = 2 * 1024 * 1024
MAX_IMAGE_URL_LENGTH = 4 * ((MAX_IMAGE_BYTES + 2) // 3) + 40
JOURNAL_SHEET_NAME = "ژورنال"
SUMMARY_SHEET_NAME = "خلاصه"
GUIDE_SHEET_NAME = "راهنما"

# Headers from the actual workbook supplied for this project.
FIELD_SPECS: tuple[tuple[str, str, str], ...] = (
    ("شماره", "trade_number", "integer"),
    ("تاریخ و ساعت ورود", "entry_at", "text"),
    ("نماد", "symbol", "text"),
    ("نوع پوزیشن", "position_type", "text"),
    ("تایم‌فریم", "timeframe", "text"),
    ("دلیل ورود (ستاپ)", "entry_setup", "text"),
    ("قیمت ورود", "entry_price", "decimal"),
    ("تعداد (کوین)", "quantity_coin", "decimal"),
    ("اهرم", "leverage", "decimal"),
    ("حد ضرر", "stop_loss", "decimal"),
    ("حد سود", "take_profit", "decimal"),
    ("ریسک به ریوارد", "risk_reward", "decimal"),
    ("تاریخ و ساعت خروج", "exit_at", "text"),
    ("قیمت خروج", "exit_price", "decimal"),
    ("کارمزد کل ($)", "total_fee_usd", "decimal"),
    ("سود/زیان ($)", "pnl_usd", "decimal"),
    ("سرمایه واردشده ($)", "capital_usd", "decimal"),
    ("سود/زیان (%)", "pnl_percent", "decimal"),
    ("نتیجه (R)", "result_r", "decimal"),
    ("اشتباه / نکته", "mistake_note", "text"),
    ("تجمعی ($)", "cumulative_pnl_usd", "decimal"),
    ("افت از اوج ($)", "drawdown_usd", "decimal"),
    ("عکس ورود", "entry_image_label", "text"),
    ("عکس خروج", "exit_image_label", "text"),
    ("شرایط بازار", "market_condition", "text"),
)

HEADER_BY_FIELD = {field: header for header, field, _kind in FIELD_SPECS}


def _normalise_header(value: Any) -> str:
    if value is None:
        return ""
    # Handles Persian ZWNJ and ordinary spacing differences in Excel headers.
    return re.sub(r"[\s\u200c\u200f\ufeff]+", "", str(value)).casefold()


def _json_safe(value: Any) -> Any:
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, Decimal):
        return str(value)
    if value is None or isinstance(value, (str, int, float, bool)):
        return value
    return str(value)


def _cell_text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, datetime):
        return value.isoformat(sep=" ")
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value).strip()


def _to_decimal(value: Any) -> Decimal | None:
    if value is None or (isinstance(value, str) and not value.strip()):
        return None
    if isinstance(value, bool):
        raise ValueError("مقدار عددی نامعتبر است.")

    if isinstance(value, Decimal):
        result = value
    else:
        text = str(value).strip().translate(
            str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")
        )
        if "," in text and "." not in text:
            text = text.replace(",", ".")
        else:
            text = text.replace(",", "")
        try:
            result = Decimal(text)
        except InvalidOperation as exc:
            raise ValueError(f"مقدار عددی نامعتبر است: {value}") from exc

    if not result.is_finite():
        raise ValueError(f"مقدار عددی نامعتبر است: {value}")
    return result


def _to_integer(value: Any) -> int | None:
    number = _to_decimal(value)
    if number is None:
        return None
    if number != number.to_integral_value():
        raise ValueError(f"عدد صحیح مورد انتظار بود: {value}")
    return int(number)


def _extract_sheet_rows(sheet) -> list[list[Any]]:
    result: list[list[Any]] = []
    for row in sheet.iter_rows(values_only=True):
        values = [_json_safe(value) for value in row]
        if any(value is not None and value != "" for value in values):
            result.append(values)
    return result


def _parse_workbook(content: bytes) -> dict[str, Any]:
    if not zipfile.is_zipfile(BytesIO(content)):
        raise ValueError("فایل انتخاب‌شده یک فایل XLSX معتبر نیست.")

    values_book = load_workbook(BytesIO(content), data_only=True)
    formulas_book = load_workbook(BytesIO(content), data_only=False)

    try:
        if JOURNAL_SHEET_NAME not in values_book.sheetnames:
            raise ValueError(
                f"برگه «{JOURNAL_SHEET_NAME}» در فایل پیدا نشد. برگه‌های موجود: "
                + ", ".join(values_book.sheetnames)
            )

        values_sheet = values_book[JOURNAL_SHEET_NAME]
        formulas_sheet = formulas_book[JOURNAL_SHEET_NAME]

        if values_sheet.max_row > MAX_DATA_ROWS + 1:
            raise ValueError(f"فایل بیشتر از {MAX_DATA_ROWS} ردیف داده دارد.")

        header_cells = [cell.value for cell in values_sheet[1]]
        header_positions = {
            _normalise_header(header): index
            for index, header in enumerate(header_cells)
            if header is not None and _normalise_header(header)
        }

        required_headers = ("نماد", "نوع پوزیشن", "قیمت ورود")
        missing_required = [
            header
            for header in required_headers
            if _normalise_header(header) not in header_positions
        ]
        if missing_required:
            raise ValueError(
                "ستون‌های ضروری در فایل وجود ندارند: " + "، ".join(missing_required)
            )

        missing_columns = [
            header
            for header, _field, _kind in FIELD_SPECS
            if _normalise_header(header) not in header_positions
        ]

        parsed_rows: list[dict[str, Any]] = []
        row_errors: list[dict[str, Any]] = []
        total_data_rows = 0

        for excel_row_number in range(2, values_sheet.max_row + 1):
            values = [cell.value for cell in values_sheet[excel_row_number]]

            def get_cell(header: str) -> Any:
                index = header_positions.get(_normalise_header(header))
                return values[index] if index is not None and index < len(values) else None

            # Ignore pre-numbered but otherwise empty template rows.
            has_trade_data = any(
                value is not None and str(value).strip() != ""
                for header, _field, _kind in FIELD_SPECS
                if header != "شماره"
                for value in [get_cell(header)]
            )
            if not has_trade_data:
                continue

            total_data_rows += 1
            row_payload: dict[str, Any] = {}
            problems: list[str] = []

            for header, field_name, kind in FIELD_SPECS:
                raw_value = get_cell(header)
                try:
                    if kind == "decimal":
                        row_payload[field_name] = _to_decimal(raw_value)
                    elif kind == "integer":
                        row_payload[field_name] = _to_integer(raw_value)
                    else:
                        row_payload[field_name] = _cell_text(raw_value)
                except ValueError as exc:
                    problems.append(f"{header}: {exc}")

            raw_data: dict[str, Any] = {}
            raw_formulas: dict[str, Any] = {}
            for index, header in enumerate(header_cells):
                if header is None:
                    continue
                raw_value = values[index] if index < len(values) else None
                raw_data[str(header)] = _json_safe(raw_value)

                formula_value = formulas_sheet.cell(excel_row_number, index + 1).value
                if isinstance(formula_value, str) and formula_value.startswith("="):
                    raw_formulas[str(header)] = formula_value

            if problems:
                row_errors.append({"row": excel_row_number, "errors": problems})
                continue

            row_payload.update(
                source_row_number=excel_row_number,
                entry_image_formula=raw_formulas.get("عکس ورود", ""),
                exit_image_formula=raw_formulas.get("عکس خروج", ""),
                raw_data=raw_data,
                raw_formulas=raw_formulas,
            )
            parsed_rows.append(row_payload)

        summary_data: list[list[Any]] = []
        initial_capital = None
        screenshot_directory = ""
        screenshot_extension = "png"

        if SUMMARY_SHEET_NAME in values_book.sheetnames:
            summary_sheet = values_book[SUMMARY_SHEET_NAME]
            summary_data = _extract_sheet_rows(summary_sheet)
            initial_capital = _to_decimal(summary_sheet["B3"].value)
            screenshot_directory = _cell_text(summary_sheet["B20"].value)
            screenshot_extension = _cell_text(summary_sheet["B21"].value) or "png"

        guide_data: list[list[Any]] = []
        if GUIDE_SHEET_NAME in values_book.sheetnames:
            guide_data = _extract_sheet_rows(values_book[GUIDE_SHEET_NAME])

        return {
            "rows": parsed_rows,
            "row_errors": row_errors,
            "total_data_rows": total_data_rows,
            "missing_columns": missing_columns,
            "initial_capital_usd": initial_capital,
            "screenshot_directory": screenshot_directory,
            "screenshot_extension": screenshot_extension,
            "summary_data": summary_data,
            "guide_data": guide_data,
        }
    finally:
        values_book.close()
        formulas_book.close()


async def _persist_import(*, file_sha256: str, file_name: str, parsed: dict[str, Any]) -> dict[str, Any]:
    existing = await JournalImportBatch.objects().where(
        JournalImportBatch.file_sha256 == file_sha256
    ).first()
    if existing is not None:
        return {"duplicate": True, "batch_id": existing.id}
    rows = parsed["rows"]
    errors = parsed["row_errors"]
    try:
        async with DB.transaction():
            now = datetime.now(timezone.utc)
            batch = JournalImportBatch(
                file_sha256=file_sha256, file_name=file_name, sheet_name=JOURNAL_SHEET_NAME,
                total_rows=parsed["total_data_rows"], imported_rows=len(rows),
                rejected_rows=len(errors), initial_capital_usd=parsed["initial_capital_usd"],
                screenshot_directory=parsed["screenshot_directory"],
                screenshot_extension=parsed["screenshot_extension"],
                summary_data=parsed["summary_data"], guide_data=parsed["guide_data"],
                created_at=now,
            )
            await batch.save()
            for start in range(0, len(rows), 200):
                await JournalTrade.insert(*(
                    JournalTrade(import_batch_id=batch.id, created_at=now, updated_at=now, **row)
                    for row in rows[start:start + 200]
                ))
        return {"duplicate": False, "batch_id": batch.id}
    except sqlite3.IntegrityError:
        existing = await JournalImportBatch.objects().where(
            JournalImportBatch.file_sha256 == file_sha256
        ).first()
        if existing is not None:
            return {"duplicate": True, "batch_id": existing.id}
        raise


def _decimal_string(value: Decimal | None) -> str | None:
    return str(value) if value is not None else None


def _image_reference(item: JournalTrade, slot: str, value: str) -> str:
    if value.startswith("data:image/"):
        return f"/api/journal/trades/{item.id}/images/{slot}?version={decode_datetime(item.updated_at).timestamp()}"
    return value


def _serialize_trade(item: JournalTrade) -> dict[str, Any]:
    return {
        "id": item.id,
        "tradeNumber": item.trade_number,
        "entryAt": item.entry_at,
        "symbol": item.symbol,
        "position": item.position_type,
        "timeframe": item.timeframe,
        "setup": item.entry_setup,
        "entryPrice": _decimal_string(item.entry_price),
        "quantity": _decimal_string(item.quantity_coin),
        "leverage": _decimal_string(item.leverage),
        "stopLoss": _decimal_string(item.stop_loss),
        "takeProfit": _decimal_string(item.take_profit),
        "rr": _decimal_string(item.risk_reward),
        "exitAt": item.exit_at,
        "exitPrice": _decimal_string(item.exit_price),
        "fees": _decimal_string(item.total_fee_usd),
        "pnl": _decimal_string(item.pnl_usd),
        "capital": _decimal_string(item.capital_usd),
        # Stored exactly as the Excel cell's numeric value. Its number format
        # in the workbook may render this ratio as a percentage.
        "pnlPercent": _decimal_string(item.pnl_percent),
        "resultR": _decimal_string(item.result_r),
        "mistake": item.mistake_note,
        "cumulative": _decimal_string(item.cumulative_pnl_usd),
        "drawdown": _decimal_string(item.drawdown_usd),
        "entryImage": _image_reference(item, "entry", item.entry_image_label),
        "exitImage": _image_reference(item, "exit", item.exit_image_label),
        "entryImageFormula": item.entry_image_formula,
        "exitImageFormula": item.exit_image_formula,
        "marketCondition": item.market_condition,
        "sourceRowNumber": item.source_row_number,
        "rawData": decode_json(item.raw_data),
        "updatedAt": decode_datetime(item.updated_at).isoformat(),
    }


async def _list_trades(limit: int, offset: int) -> dict[str, Any]:
    total = await JournalTrade.count()
    items = await JournalTrade.objects().order_by(JournalTrade.id).limit(limit).offset(offset)
    return {"total": total, "limit": limit, "offset": offset,
            "trades": [_serialize_trade(item) for item in items]}


@router.post("/import")
async def import_journal_excel(file: UploadFile = File(...)):
    filename = Path(file.filename or "journal.xlsx").name
    if Path(filename).suffix.lower() != ".xlsx":
        raise HTTPException(
            status_code=415,
            detail="فعلاً فقط فایل XLSX پشتیبانی می‌شود؛ فایل XLS قدیمی پشتیبانی نمی‌شود.",
        )

    content = await file.read(MAX_FILE_BYTES + 1)
    if not content:
        raise HTTPException(status_code=400, detail="فایل خالی است.")
    if len(content) > MAX_FILE_BYTES:
        raise HTTPException(status_code=413, detail="حجم فایل نباید بیشتر از ۱۰ مگابایت باشد.")

    file_sha256 = hashlib.sha256(content).hexdigest()

    try:
        parsed = await run_in_threadpool(_parse_workbook, content)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=422,
            detail="خواندن فایل Excel ناموفق بود. مطمئن شو فایل سالم و با فرمت XLSX ذخیره شده است.",
        ) from exc
    finally:
        await file.close()

    if not parsed["rows"]:
        raise HTTPException(
            status_code=422,
            detail={
                "message": "هیچ ردیف معتبر معاملاتی برای ذخیره پیدا نشد.",
                "row_errors": parsed["row_errors"][:100],
                "missing_columns": parsed["missing_columns"],
            },
        )

    saved = await _persist_import(
        file_sha256=file_sha256,
        file_name=filename,
        parsed=parsed,
    )
    if saved["duplicate"]:
        raise HTTPException(
            status_code=409,
            detail=f"این فایل قبلاً وارد شده است. شناسه واردسازی: {saved['batch_id']}",
        )

    return {
        "success": True,
        "message": "اطلاعات ژورنال از Excel وارد SQLite شد.",
        "batchId": saved["batch_id"],
        "fileName": filename,
        "totalRows": parsed["total_data_rows"],
        "importedRows": len(parsed["rows"]),
        "rejectedRows": len(parsed["row_errors"]),
        "missingColumns": parsed["missing_columns"],
        "rowErrors": parsed["row_errors"][:100],
        "initialCapitalUsd": _decimal_string(parsed["initial_capital_usd"]),
        "screenshotDirectory": parsed["screenshot_directory"],
        "screenshotExtension": parsed["screenshot_extension"],
    }


@router.get("/trades")
async def list_journal_trades(
    limit: int = Query(default=500, ge=1, le=5000),
    offset: int = Query(default=0, ge=0),
):
    return await _list_trades(limit=limit, offset=offset)


Amount = Annotated[Decimal, Field(max_digits=36, decimal_places=18)]
PositiveAmount = Annotated[Amount, Field(ge=0)]


class JournalEntry(BaseModel):
    entryAt: str = Field(min_length=1, max_length=100)
    symbol: str = Field(min_length=1, max_length=64)
    position: str = Field(min_length=1, max_length=24)
    timeframe: str = Field(default="", max_length=32)
    setup: str = Field(default="", max_length=4096)
    entryPrice: PositiveAmount
    quantity: PositiveAmount
    leverage: PositiveAmount = Decimal(1)
    stopLoss: Amount = Decimal(0)
    takeProfit: Amount = Decimal(0)
    exitAt: str = Field(default="", max_length=100)
    exitPrice: PositiveAmount = Decimal(0)
    fees: PositiveAmount = Decimal(0)
    mistake: str = Field(default="", max_length=4096)
    marketCondition: str = Field(default="", max_length=32)
    entryImage: str | None = Field(default=None, max_length=MAX_IMAGE_URL_LENGTH)
    exitImage: str | None = Field(default=None, max_length=MAX_IMAGE_URL_LENGTH)


class JournalEdit(JournalEntry):
    entryAt: str = Field(default="", min_length=1, max_length=100)
    symbol: str = Field(default="", min_length=1, max_length=64)
    position: str = Field(default="", min_length=1, max_length=24)
    entryPrice: PositiveAmount = Decimal(0)
    quantity: PositiveAmount = Decimal(0)
    updatedAt: datetime


class JournalRevision(BaseModel):
    id: int = Field(gt=0)
    updatedAt: datetime


def _decode_image(value: str) -> tuple[str, bytes]:
    header, _, encoded = value.partition(",")
    if header not in {f"data:image/{kind};base64" for kind in ("png", "jpeg", "gif", "webp", "avif")}:
        raise HTTPException(422, "نوع تصویر پشتیبانی نمی‌شود.")
    try:
        content = base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(422, "تصویر نامعتبر است.") from exc
    if not content or len(content) > MAX_IMAGE_BYTES:
        raise HTTPException(422, "حجم تصویر باید بین صفر و ۲ مگابایت باشد.")
    return header[5:-7], content


_ENTRY_FIELDS = {
    "entryAt": "entry_at", "symbol": "symbol", "position": "position_type",
    "timeframe": "timeframe", "setup": "entry_setup", "entryPrice": "entry_price",
    "quantity": "quantity_coin", "leverage": "leverage", "stopLoss": "stop_loss",
    "takeProfit": "take_profit", "exitAt": "exit_at", "exitPrice": "exit_price",
    "fees": "total_fee_usd", "mistake": "mistake_note", "marketCondition": "market_condition",
}
_FINANCIAL_FIELDS = {
    "entry_price", "exit_price", "quantity_coin", "leverage", "stop_loss", "take_profit",
    "total_fee_usd", "position_type",
}


def _manual_values(entry: JournalEntry, previous: JournalTrade | None = None) -> dict[str, Any]:
    fields = entry.model_dump(exclude_unset=previous is not None)
    values = {column: fields[field] for field, column in _ENTRY_FIELDS.items() if field in fields}
    if "symbol" in values:
        values["symbol"] = values["symbol"].strip()
        if not values["symbol"]:
            raise HTTPException(422, "نماد معامله الزامی است.")
    for field, column in (("entryImage", "entry_image_label"), ("exitImage", "exit_image_label")):
        value = fields.get(field)
        if value is None:
            continue
        if value:
            _decode_image(value)
        values[column] = value
    if _FINANCIAL_FIELDS.intersection(values):
        amounts = {name: values.get(name, getattr(previous, name, None)) for name in _FINANCIAL_FIELDS}
        direction = -1 if (amounts["position_type"] or "").casefold() in {"شورت", "short"} else 1
        price = amounts["entry_price"] or Decimal(0)
        quantity = amounts["quantity_coin"] or Decimal(0)
        exit_price = amounts["exit_price"]
        pnl = (exit_price - price) * quantity * direction - (amounts["total_fee_usd"] or 0) if exit_price else Decimal(0)
        capital = price * quantity / max(amounts["leverage"] or 1, 1)
        risk = abs(price - (amounts["stop_loss"] or 0)) * quantity
        reward = abs((amounts["take_profit"] or 0) - price) * quantity
        values.update(
            pnl_usd=pnl, capital_usd=capital, pnl_percent=pnl / capital * 100 if capital else 0,
            risk_reward=reward / risk if risk else 0, result_r=pnl / risk if risk and exit_price else 0,
        )
    if values:
        values["updated_at"] = datetime.now(timezone.utc)
    return values


def _check_revision(trade: JournalTrade, updated_at: datetime) -> None:
    if decode_datetime(trade.updated_at) != decode_datetime(updated_at):
        raise HTTPException(409, "این معامله تغییر کرده است. ابتدا ژورنال را دوباره بارگذاری کنید.")


@router.post("/trades", status_code=201)
async def create_journal_trade(entry: JournalEntry):
    values = _manual_values(entry)
    trade = JournalTrade(created_at=values["updated_at"], **values)
    await trade.save()
    return _serialize_trade(trade)


@router.patch("/trades/{trade_id}")
async def update_journal_trade(trade_id: int, entry: JournalEdit):
    async with DB.transaction(transaction_type=TransactionType.immediate):
        trade = await JournalTrade.objects().where(JournalTrade.id == trade_id).first()
        if trade is None:
            raise HTTPException(404, "معامله پیدا نشد.")
        _check_revision(trade, entry.updatedAt)
        values = _manual_values(entry, trade)
        if values:
            for name, value in values.items():
                setattr(trade, name, value)
            await trade.save(columns=list(values))
    return _serialize_trade(trade)


@router.delete("/trades")
async def delete_journal_trades(trades: Annotated[list[JournalRevision], Field(min_length=1)]):
    revisions = {trade.id: trade.updatedAt for trade in trades}
    if len(revisions) != len(trades):
        raise HTTPException(422, "هر معامله فقط یک بار در درخواست حذف وارد شود.")
    ids = list(revisions)
    async with DB.transaction(transaction_type=TransactionType.immediate):
        for start in range(0, len(ids), 200):
            chunk = ids[start:start + 200]
            condition = JournalTrade.id.is_in(chunk)
            existing = await JournalTrade.objects().where(condition)
            if len(existing) != len(chunk):
                raise HTTPException(409, "یک یا چند معامله حذف شده‌اند. ژورنال را دوباره بارگذاری کنید.")
            for trade in existing:
                _check_revision(trade, revisions[trade.id])
            await JournalTrade.delete().where(condition)
    return {"deleted": len(ids)}


@router.get("/trades/{trade_id}/images/{slot}")
async def get_journal_image(trade_id: int, slot: Literal["entry", "exit"]):
    trade = await JournalTrade.objects().where(JournalTrade.id == trade_id).first()
    value = getattr(trade, f"{slot}_image_label", "")
    if not value.startswith("data:image/"):
        raise HTTPException(404, "تصویر پیدا نشد.")
    media_type, content = _decode_image(value)
    return Response(content, media_type=media_type, headers={"X-Content-Type-Options": "nosniff"})
