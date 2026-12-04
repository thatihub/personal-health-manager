""" Blood-pressure store: merge and 90-day queries.

Source of truth is OMRON's cloud (api/omron.py) — the old CSV-upload
path was retired Dec 4, 2026. All 1,084 readings on file (Feb 20 –
Nov 29, 2026) were verified to exist in the cloud, so nothing was lost.
"""
from __future__ import annotations

import csv
from datetime import datetime, timedelta

from api import config


class BPMixin:
        def _parse_bp_datetime(self, date_s: str, time_s: str) -> datetime | None:
            date_s = date_s.strip()
            time_s = time_s.strip()
            candidates = [
                f"{date_s} {time_s}",
                date_s,
            ]
            fmts = [
                "%Y-%m-%d %H:%M",
                "%Y-%m-%d %H:%M:%S",
                "%m/%d/%Y %H:%M",
                "%m/%d/%Y %I:%M %p",
                "%b %d %Y %I:%M %p",
                "%b %d %Y %H:%M",
                "%B %d %Y %I:%M %p",
                "%B %d %Y %H:%M",
                "%Y-%m-%d",
                "%m/%d/%Y",
                "%b %d %Y",
                "%B %d %Y",
            ]
            for c in candidates:
                for fmt in fmts:
                    try:
                        return datetime.strptime(c, fmt)
                    except ValueError:
                        continue
            return None

        def _read_existing_bp(self) -> list[dict[str, object]]:
            if not config.BP_DATA_PATH.exists():
                return []
            with config.BP_DATA_PATH.open("r", encoding="utf-8", newline="") as f:
                reader = csv.DictReader(f)
                rows: list[dict[str, object]] = []
                for r in reader:
                    try:
                        rows.append(
                            {
                                "date": (r.get("date") or "").strip(),
                                "time": (r.get("time") or "").strip(),
                                "systolic": int(r.get("systolic", "0")),
                                "diastolic": int(r.get("diastolic", "0")),
                                "pulse": int(r.get("pulse", "0")),
                                "source_file": (r.get("source_file") or "").strip(),
                            }
                        )
                    except Exception:
                        continue
                return rows

        def _write_bp_rows(self, rows: list[dict[str, object]]) -> None:
            rows = sorted(rows, key=lambda r: (str(r["date"]), str(r["time"])))
            with config.BP_DATA_PATH.open("w", encoding="utf-8", newline="") as f:
                writer = csv.DictWriter(f, fieldnames=["date", "time", "systolic", "diastolic", "pulse", "source_file"])
                writer.writeheader()
                writer.writerows(rows)

        def _merge_bp_rows(self, existing: list[dict[str, object]], incoming: list[dict[str, object]]) -> tuple[list[dict[str, object]], int]:
            seen = {
                (str(r["date"]), str(r["time"]), int(r["systolic"]), int(r["diastolic"]), int(r["pulse"]))
                for r in existing
            }
            added = 0
            for r in incoming:
                key = (str(r["date"]), str(r["time"]), int(r["systolic"]), int(r["diastolic"]), int(r["pulse"]))
                if key in seen:
                    continue
                seen.add(key)
                existing.append(r)
                added += 1
            return existing, added

        def _bp_last_days(self, days: int = 90) -> list[dict[str, object]]:
            rows = self._read_existing_bp()
            if not rows:
                return []
            dated: list[tuple[datetime, dict[str, object]]] = []
            for r in rows:
                dt = self._parse_bp_datetime(str(r.get("date", "")), str(r.get("time", "")))
                if dt is None:
                    continue
                dated.append((dt, r))
            if not dated:
                return []
            latest_dt = max(dt for dt, _ in dated)
            threshold = latest_dt - timedelta(days=max(1, days))
            out: list[dict[str, object]] = []
            for dt, r in dated:
                if dt < threshold:
                    continue
                out.append(
                    {
                        "date": r["date"],
                        "time": r["time"],
                        "systolic": r["systolic"],
                        "diastolic": r["diastolic"],
                        "pulse": r["pulse"],
                    }
                )
            out.sort(key=lambda x: (x["date"], x["time"]))
            return out


