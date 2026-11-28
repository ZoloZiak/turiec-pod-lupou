#!/usr/bin/env python3
"""
TatraSyn Forensic MVP Server (http://127.0.0.1:8787).

Pri štarte skontroluje lokálnu databázu `data/tatrasyn.db` – ak je prázdna,
automaticky stiahne živé denné XML exporty CRZ a reálnu telemetriu sústavy SR + cien OKTE.

Endpointy:
- GET  /api/overview?flag=...&q=...  -> Reálne dáta sústavy, agregácie CRZ a filtrovaná tabuľka zmlúv
- GET  /api/contract/<crz_id>        -> Detail reálnej zmluvy + živý Z3 SMT audit a SMT-LIB 2.0 výpis
- POST /api/sync                     -> Manuálna synchronizácia čerstvých dát z crz.gov.sk a ENTSO-E/OKTE
"""

from __future__ import annotations

import argparse
import json
import mimetypes
import sys
import threading
import urllib.parse
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
UI_DIR = ROOT_DIR / "ui"
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

from backend.auditor import build_dashboard_overview, inspect_single_contract
from backend.ingest import get_connection, run_full_sync

SYNC_LOCK = threading.Lock()


def ensure_initial_data(days: int = 3) -> None:
    conn = get_connection()
    try:
        cnt = conn.execute("SELECT COUNT(*) AS c FROM crz_contracts").fetchone()["c"]
    finally:
        conn.close()
    if cnt == 0:
        print(f"[TATRASYN-INIT] Databáza je prázdna – sťahujem živé dáta CRZ ({days} dni) + SEPS/OKTE...")
        res = run_full_sync(max_crz_days=days)
        print(f"[TATRASYN-INIT] Hotovo: {res}")


class TatraSynHTTPHandler(BaseHTTPRequestHandler):
    def log_message(self, fmt: str, *args: object) -> None:
        sys.stderr.write(f"[HTTP] {self.command} {self.path} -> {fmt % args}\n")

    def _send_json(self, payload: object, status: int = HTTPStatus.OK) -> None:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def _serve_static(self, rel_path: str) -> None:
        clean = rel_path.lstrip("/") or "index.html"
        target = (UI_DIR / clean).resolve()
        if not str(target).startswith(str(UI_DIR.resolve())) or not target.is_file():
            self._send_json({"error": "NOT_FOUND"}, HTTPStatus.NOT_FOUND)
            return

        ctype, _ = mimetypes.guess_type(str(target))
        if target.suffix == ".js":
            ctype = "application/javascript; charset=utf-8"
        elif target.suffix == ".css":
            ctype = "text/css; charset=utf-8"
        elif target.suffix == ".html":
            ctype = "text/html; charset=utf-8"

        data = target.read_bytes()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", ctype or "application/octet-stream")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)

        if path == "/api/overview":
            flag_f = (qs.get("flag", ["ANY_FLAGGED"])[0] or "").strip()
            query_s = (qs.get("q", [""])[0] or "").strip()
            conn = get_connection()
            try:
                data = build_dashboard_overview(conn, flag_filter=flag_f, query=query_s, limit=150)
            finally:
                conn.close()
            self._send_json(data)
            return

        if path.startswith("/api/contract/"):
            tail = path.rsplit("/", 1)[-1]
            try:
                cid = int(tail)
            except ValueError:
                self._send_json({"error": "INVALID_CRZ_ID"}, HTTPStatus.BAD_REQUEST)
                return
            conn = get_connection()
            try:
                detail = inspect_single_contract(conn, cid)
            finally:
                conn.close()
            if not detail:
                self._send_json({"error": "NOT_FOUND"}, HTTPStatus.NOT_FOUND)
                return
            self._send_json(detail)
            return

        self._serve_static(path)

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/sync":
            length = int(self.headers.get("Content-Length", "0"))
            body = self.rfile.read(length) if length > 0 else b"{}"
            try:
                req_data = json.loads(body.decode("utf-8"))
            except json.JSONDecodeError:
                req_data = {}
            days = max(1, min(7, int(req_data.get("days", 3))))
            with SYNC_LOCK:
                sync_res = run_full_sync(max_crz_days=days)
            self._send_json(sync_res)
            return

        self._send_json({"error": "UNKNOWN_ENDPOINT"}, HTTPStatus.NOT_FOUND)


def run_selftest() -> int:
    ensure_initial_data(days=2)
    conn = get_connection()
    try:
        ov = build_dashboard_overview(conn, flag_filter="ANY_FLAGGED", limit=20)
        db_s = ov["db_summary"]
        grid_l = ov["grid_live"]
        print("=" * 78)
        print("TATRASYN REAL-DATA MVP :: SELFTEST NAD ŽIVÝMI DÁTAMI SR")
        print("=" * 78)
        print(f"Stiahnuté dni CRZ       : {db_s['days_ingested']}")
        print(f"Počet reálnych zmlúv    : {db_s['total_contracts']:,}")
        print(f"Surový objem v CRZ      : {db_s['raw_total_eur']:,.2f} EUR")
        print(f"Očistený objem (bez preklepov): {db_s['clean_total_eur']:,.2f} EUR")
        print(f"Zachytené chyby/anomálie: {db_s['flag_counts']}")
        latest_g = grid_l.get("latest", {})
        z3_g = grid_l.get("z3_audit", {})
        print(
            f"Živá sústava SR         : Load={latest_g.get('load_mw')} MW | "
            f"Jadro={latest_g.get('nuclear_mw')} MW | Plyn={latest_g.get('fossil_gas_mw')} MW | "
            f"OKTE={latest_g.get('spot_price_eur_mwh')} EUR/MWh"
        )
        print(f"Z3 SEPS N-1 (-470 MW)   : {z3_g.get('verdict')} (rezerva={z3_g.get('post_470mw_trip_headroom_mw')} MW)")

        if ov["contracts"]:
            sample_id = ov["contracts"][0]["crz_id"]
            det = inspect_single_contract(conn, int(sample_id))
            assert det is not None
            print(
                f"Z3 detail zmluvy #{sample_id}: {det['z3_audit']['verdict']} | "
                f"axiómy={det['z3_audit']['violated_axioms']}"
            )
        print("SELFTEST OK.")
        return 0
    finally:
        conn.close()


def main() -> int:
    parser = argparse.ArgumentParser(description="TatraSyn Real-Data Forensic MVP")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8787)
    parser.add_argument("--days", type=int, default=3)
    parser.add_argument("--selftest", action="store_true")
    args = parser.parse_args()

    if args.selftest:
        return run_selftest()

    ensure_initial_data(days=args.days)
    server = ThreadingHTTPServer((args.host, args.port), TatraSynHTTPHandler)
    print(f"TatraSyn Forensic MVP beží na http://{args.host}:{args.port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
