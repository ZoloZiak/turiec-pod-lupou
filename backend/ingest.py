"""
Živý dátový ingestor pre TatraSyn MVP.

Ťahá výhradne reálne verejné dáta Slovenskej republiky bez akýchkoľvek syntetických náhrad:
1. Denné XML exporty Centrálneho registra zmlúv (https://www.crz.gov.sk/export/YYYY-MM-DD.zip)
2. Reálnu 15-min/hodinovú výrobu a zaťaženie sústavy SR (ENTSO-E / SEPS cez api.energy-charts.info)
3. Reálne spotové ceny elektriny na slovenskom dennom trhu OKTE (bzn=SK v EUR/MWh)

Všetky záznamy ukladá idempotentne do lokálnej SQLite databázy `data/tatrasyn.db`.
"""

from __future__ import annotations

import datetime as dt
import io
import json
import re
import sqlite3
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from typing import Dict, List, Optional, Tuple

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
DB_PATH = DATA_DIR / "tatrasyn.db"

USER_AGENT = "TatraSyn-ForensicMVP/0.2 (+https://www.crz.gov.sk)"


def get_connection(db_path: Path = DB_PATH) -> sqlite3.Connection:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA synchronous=NORMAL;")
    init_schema(conn)
    return conn


def init_schema(conn: sqlite3.Connection) -> None:
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS crz_contracts (
            crz_id INTEGER PRIMARY KEY,
            export_date TEXT NOT NULL,
            nazov TEXT,
            predmet TEXT,
            buyer_name TEXT,
            buyer_ico TEXT,
            buyer_address TEXT,
            supplier_name TEXT,
            supplier_ico TEXT,
            supplier_address TEXT,
            suma_zmluva REAL NOT NULL DEFAULT 0.0,
            suma_spolu REAL NOT NULL DEFAULT 0.0,
            datum_podpisu TEXT,
            datum_zverejnene TEXT,
            datum_ucinnost TEXT,
            datum_platnost_do TEXT,
            druh INTEGER,          -- 1 = zmluva, 2 = dodatok
            typ INTEGER,
            stav INTEGER,
            rezort_id TEXT,
            uvo_url TEXT,
            crz_url TEXT,
            ingested_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_crz_suma ON crz_contracts(suma_spolu DESC);
        CREATE INDEX IF NOT EXISTS idx_crz_supplier_ico ON crz_contracts(supplier_ico);
        CREATE INDEX IF NOT EXISTS idx_crz_buyer_ico ON crz_contracts(buyer_ico);
        CREATE INDEX IF NOT EXISTS idx_crz_export_date ON crz_contracts(export_date);

        CREATE TABLE IF NOT EXISTS grid_telemetry (
            ts_unix INTEGER PRIMARY KEY,
            ts_iso TEXT NOT NULL,
            nuclear_mw REAL,
            fossil_gas_mw REAL,
            hydro_ror_mw REAL,
            hydro_reservoir_mw REAL,
            hydro_pumped_gen_mw REAL,
            hydro_pumped_cons_mw REAL,
            biomass_mw REAL,
            solar_mw REAL,
            cross_border_mw REAL,
            load_mw REAL,
            residual_load_mw REAL,
            renewable_share_pct REAL,
            spot_price_eur_mwh REAL
        );

        CREATE TABLE IF NOT EXISTS sync_runs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ran_at TEXT NOT NULL,
            crz_days_fetched TEXT,
            crz_rows_upserted INTEGER,
            grid_points_upserted INTEGER,
            notes TEXT
        );
        """
    )
    conn.commit()


def _http_get(url: str, timeout: int = 18) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def _clean_ico(raw: str) -> str:
    digits = re.sub(r"\D", "", raw or "")
    if not digits:
        return ""
    if len(digits) < 8:
        digits = digits.zfill(8)
    return digits


def _parse_float(raw: str) -> float:
    if not raw:
        return 0.0
    cleaned = raw.strip().replace(" ", "").replace(",", ".")
    try:
        return float(cleaned)
    except ValueError:
        return 0.0


def _parse_int(raw: str) -> int:
    try:
        return int((raw or "0").strip())
    except ValueError:
        return 0


def sync_crz_days(conn: sqlite3.Connection, max_days: int = 4, lookback_limit: int = 9) -> Tuple[List[str], int]:
    """
    Stiahne posledných `max_days` reálne dostupných denných XML exportov z crz.gov.sk.
    Prechádza dni od dnes smerom dozadu, preskakuje ešte nevygenerované dnešné/víkendové archívy.
    """
    today = dt.date.today()
    fetched_dates: List[str] = []
    total_rows = 0
    now_iso = dt.datetime.now(dt.timezone.utc).isoformat()

    for offset in range(lookback_limit):
        if len(fetched_dates) >= max_days:
            break
        day_str = (today - dt.timedelta(days=offset)).isoformat()
        url = f"https://www.crz.gov.sk/export/{day_str}.zip"
        try:
            raw_zip = _http_get(url, timeout=20)
            zf = zipfile.ZipFile(io.BytesIO(raw_zip))
            xml_names = [n for n in zf.namelist() if n.lower().endswith(".xml")]
            if not xml_names:
                continue
            root = ET.fromstring(zf.read(xml_names[0]))
        except (urllib.error.HTTPError, urllib.error.URLError, zipfile.BadZipFile, ET.ParseError):
            continue

        batch: List[Tuple[object, ...]] = []
        for z in root:
            fields = {child.tag: (child.text or "").strip() for child in z}
            crz_id = _parse_int(fields.get("ID") or fields.get("crzid"))
            if crz_id <= 0:
                continue

            # V CRZ XML: zs1/ico1 je spravidla objednávateľ (štát) alebo 1. zmluvná strana, zs2/ico dodávateľ
            buyer_name = fields.get("zs1", "")
            buyer_ico = _clean_ico(fields.get("ico1", ""))
            buyer_addr = fields.get("sidlo1", "")
            supplier_name = fields.get("zs2", "")
            supplier_ico = _clean_ico(fields.get("ico", ""))
            supplier_addr = fields.get("sidlo", "")

            batch.append(
                (
                    crz_id,
                    day_str,
                    fields.get("nazov", ""),
                    fields.get("predmet", ""),
                    buyer_name,
                    buyer_ico,
                    buyer_addr,
                    supplier_name,
                    supplier_ico,
                    supplier_addr,
                    _parse_float(fields.get("suma_zmluva", "0")),
                    _parse_float(fields.get("suma_spolu", "0")),
                    fields.get("datum", ""),
                    fields.get("datum_zverejnene", ""),
                    fields.get("datum_ucinnost", ""),
                    fields.get("datum_platnost_do", ""),
                    _parse_int(fields.get("druh", "1")),
                    _parse_int(fields.get("typ", "1")),
                    _parse_int(fields.get("stav", "0")),
                    fields.get("rezort", ""),
                    fields.get("uvo", ""),
                    f"https://www.crz.gov.sk/zmluva/{crz_id}/",
                    now_iso,
                )
            )

        conn.executemany(
            """
            INSERT OR REPLACE INTO crz_contracts (
                crz_id, export_date, nazov, predmet,
                buyer_name, buyer_ico, buyer_address,
                supplier_name, supplier_ico, supplier_address,
                suma_zmluva, suma_spolu,
                datum_podpisu, datum_zverejnene, datum_ucinnost, datum_platnost_do,
                druh, typ, stav, rezort_id, uvo_url, crz_url, ingested_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            batch,
        )
        conn.commit()
        fetched_dates.append(day_str)
        total_rows += len(batch)

    return fetched_dates, total_rows


def sync_sk_grid_and_prices(conn: sqlite3.Connection) -> int:
    """Stiahne živú výrobu sústavy SR (ENTSO-E / SEPS) a spotové ceny OKTE (bzn=SK)."""
    power_raw = json.loads(_http_get("https://api.energy-charts.info/public_power?country=sk", timeout=18))
    price_raw = json.loads(_http_get("https://api.energy-charts.info/price?bzn=SK", timeout=18))

    price_by_ts: Dict[int, Optional[float]] = {}
    for ts, pval in zip(price_raw.get("unix_seconds", []), price_raw.get("price", [])):
        price_by_ts[int(ts)] = float(pval) if pval is not None else None

    series_map: Dict[str, List[Optional[float]]] = {}
    for item in power_raw.get("production_types", []):
        series_map[item.get("name", "")] = item.get("data", [])

    timestamps: List[int] = [int(t) for t in power_raw.get("unix_seconds", [])]

    def val_at(name: str, idx: int) -> Optional[float]:
        arr = series_map.get(name)
        if not arr or idx >= len(arr) or arr[idx] is None:
            return None
        return float(arr[idx])

    rows: List[Tuple[object, ...]] = []
    for i, ts in enumerate(timestamps):
        load_v = val_at("Load", i)
        nuc_v = val_at("Nuclear", i)
        # Ukladáme len časové body, kde už sú reálne odmerané hodnoty sústavy (nie prázdne budúce sloty)
        if load_v is None and nuc_v is None:
            continue

        # Ak spotová cena je hodinová a výkon 15-minútový, priradíme hodinovú cenu (zaokrúhlenie nadol na 3600s)
        spot = price_by_ts.get(ts)
        if spot is None:
            spot = price_by_ts.get((ts // 3600) * 3600)

        iso_str = dt.datetime.fromtimestamp(ts, tz=dt.timezone.utc).isoformat()
        rows.append(
            (
                ts,
                iso_str,
                nuc_v,
                val_at("Fossil gas", i),
                val_at("Hydro Run-of-River", i),
                val_at("Hydro water reservoir", i),
                val_at("Hydro pumped storage", i),
                val_at("Hydro pumped storage consumption", i),
                val_at("Biomass", i),
                val_at("Solar", i),
                val_at("Cross border electricity trading", i),
                load_v,
                val_at("Residual load", i),
                val_at("Renewable share of load", i),
                spot,
            )
        )

    conn.executemany(
        """
        INSERT OR REPLACE INTO grid_telemetry (
            ts_unix, ts_iso, nuclear_mw, fossil_gas_mw, hydro_ror_mw,
            hydro_reservoir_mw, hydro_pumped_gen_mw, hydro_pumped_cons_mw,
            biomass_mw, solar_mw, cross_border_mw, load_mw,
            residual_load_mw, renewable_share_pct, spot_price_eur_mwh
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        rows,
    )
    conn.commit()
    return len(rows)


def run_full_sync(max_crz_days: int = 3) -> Dict[str, object]:
    conn = get_connection()
    try:
        dates, crz_count = sync_crz_days(conn, max_days=max_crz_days)
        grid_count = sync_sk_grid_and_prices(conn)
        now_iso = dt.datetime.now(dt.timezone.utc).isoformat()
        conn.execute(
            """
            INSERT INTO sync_runs (ran_at, crz_days_fetched, crz_rows_upserted, grid_points_upserted, notes)
            VALUES (?, ?, ?, ?, ?)
            """,
            (now_iso, ",".join(dates), crz_count, grid_count, "OK"),
        )
        conn.commit()
        return {
            "ran_at": now_iso,
            "crz_days_fetched": dates,
            "crz_rows_upserted": crz_count,
            "grid_points_upserted": grid_count,
        }
    finally:
        conn.close()
