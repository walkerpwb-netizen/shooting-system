"""Aggregate external page requests without retaining IPs or URL parameters."""
import asyncio
from collections import Counter
from datetime import date, datetime, timedelta, timezone
import fcntl
import gzip
import hashlib
import ipaddress
import os
from pathlib import Path
import re
from urllib.parse import parse_qs, urlsplit
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func

from database import SessionLocal
from models import ExternalVisitCursor, ExternalVisitDaily, ExternalVisitState

LOG_DIRECTORY = Path('/var/log/nginx')
LOCK_PATH = Path(__file__).resolve().parent / '.private' / 'external-visits.lock'
WARSAW = ZoneInfo('Europe/Warsaw')
MAX_LOG_BYTES = 64 * 1024 * 1024
LOG_LINE = re.compile(r'^\S+ \S+ \S+ \[([^\]]+)\] "((?:[^"\\]|\\.)*)" (\d{3}) \S+ "((?:[^"\\]|\\.)*)" "((?:[^"\\]|\\.)*)"')
BOT_UA = re.compile(r'bot|spider|crawl|slurp|headless|scanner|preview|fetch|monitor|uptime|curl|wget|python|go-http|node|aiohttp|facebookexternalhit', re.I)
PUBLIC_PATHS = frozenset({
    '/', '/organizatorzy', '/o-projekcie', '/lista-kontrolna-organizacji-zawodow',
    '/instrukcja-sedziowania', '/jak-sie-zapisac', '/dla-organizatorow', '/regulamin',
    '/polityka-prywatnosci', '/publikacja-wynikow', '/wesprzyj-nas', '/premium',
    '/premium/regulamin', '/competitions', '/competitions/map', '/trainings',
    '/shooting-ranges', '/shooting-ranges/map', '/kontakt', '/pobierz-aplikacje',
    '/aktualnosci', '/historical-results', '/live-results', '/ranking', '/login', '/register',
})
PUBLIC_DETAILS = re.compile(r'^/(?:competitions|trainings|shooting-ranges|organizatorzy)/[1-9][0-9]{0,9}$')
PUBLIC_RESULTS = re.compile(r'^/(?:live-results|historical-results)/[1-9][0-9]{0,9}(?:/[1-9][0-9]{0,9})?$')
PUBLIC_CITIES = re.compile(r'^/shooting-ranges/miasta/[a-z0-9-]{1,80}$')
HOSTNAME = re.compile(r'^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$')


def parse_line(line):
    match = LOG_LINE.match(line)
    if not match:
        return None, None
    raw_time, request, status, referer, ua = match.groups()
    try:
        timestamp = datetime.strptime(raw_time, '%d/%b/%Y:%H:%M:%S %z').astimezone(timezone.utc)
        method, target, _protocol = request.split(' ', 2)
        target_url = urlsplit(target)
    except (ValueError, TypeError):
        return None, None
    if method != 'GET' or status not in {'200', '304'} or not ua or BOT_UA.search(ua):
        return timestamp, None
    # Next.js prefetch/navigation fetches are not reliable evidence of a visit.
    if '_rsc' in parse_qs(target_url.query, keep_blank_values=True):
        return timestamp, None
    path = target_url.path.rstrip('/') or '/'
    if path not in PUBLIC_PATHS and not PUBLIC_DETAILS.fullmatch(path) and not PUBLIC_CITIES.fullmatch(path) and not PUBLIC_RESULTS.fullmatch(path):
        return timestamp, None
    try:
        origin = urlsplit(referer)
        host = (origin.hostname or '').lower().rstrip('.')
        if origin.scheme not in {'http', 'https'} or origin.username or origin.password:
            return timestamp, None
        if host in {'system-strzelecki.pl', 'www.system-strzelecki.pl'} or not HOSTNAME.fullmatch(host):
            return timestamp, None
        try:
            ipaddress.ip_address(host)
            return timestamp, None
        except ValueError:
            pass
    except ValueError:
        return timestamp, None
    return timestamp, (timestamp.astimezone(WARSAW).date(), path, host)


def log_files(directory):
    files = []
    for path in directory.glob('access.log*'):
        match = re.fullmatch(r'access\.log(?:\.(\d+)(\.gz)?)?', path.name)
        if match and path.is_file():
            files.append((int(match.group(1) or '0'), path))
    return [path for _, path in sorted(files, key=lambda item: item[0], reverse=True)]


def read_log(path):
    # Bind the checkpoint to the opened file, even if rotation renames it.
    with path.open('rb') as raw:
        stat = os.fstat(raw.fileno())
        if path.name.endswith('.gz'):
            with gzip.GzipFile(fileobj=raw, mode='rb') as stream:
                data = stream.read(MAX_LOG_BYTES + 1)
        else:
            data = raw.read(MAX_LOG_BYTES + 1)
    if len(data) > MAX_LOG_BYTES:
        raise RuntimeError('Log przekracza limit bezpiecznego odczytu.')
    end = data.rfind(b'\n') + 1
    return data[:end], f'{stat.st_dev}:{stat.st_ino}'


def ingest(db, files, now):
    if not files:
        raise RuntimeError('Brak dostępnych logów ruchu.')
    state = db.get(ExternalVisitState, 1)
    if state is None:
        state = ExternalVisitState(id=1)
        db.add(state)
    cursors = {row.file_key: row for row in db.query(ExternalVisitCursor).all()}
    increments = Counter()
    earliest = datetime.fromisoformat(state.earliest_log_at) if state.earliest_log_at else None
    for path in files:
        data, key = read_log(path)
        # Match a consumed prefix even if logrotate compressed and renamed it.
        previous = cursors.get(key)
        if previous and previous.offset <= len(data) and hashlib.sha256(data[:previous.offset]).hexdigest() == previous.digest:
            offset = previous.offset
        else:
            sizes = {row.offset for row in cursors.values() if 0 < row.offset <= len(data)}
            hashes = {size: hashlib.sha256(data[:size]).hexdigest() for size in sizes}
            matches = [row.offset for row in cursors.values() if row.offset in hashes and hashes[row.offset] == row.digest]
            offset = max(matches, default=0)
        for raw in data[offset:].splitlines():
            timestamp, entry = parse_line(raw.decode('utf-8', errors='replace'))
            if timestamp and (earliest is None or timestamp < earliest):
                earliest = timestamp
            if entry:
                increments[entry] += 1
        cursor = cursors.get(key)
        if cursor is None:
            cursor = ExternalVisitCursor(file_key=key)
            cursors[key] = cursor
            db.add(cursor)
        cursor.offset = len(data)
        cursor.digest = hashlib.sha256(data).hexdigest()
        cursor.last_seen_at = now.isoformat()
    for (day, path, source), count in increments.items():
        row = db.query(ExternalVisitDaily).filter_by(day=day, path=path, source=source).one_or_none()
        if row is None:
            db.add(ExternalVisitDaily(day=day, path=path, source=source, requests=count))
        else:
            row.requests += count
    state.earliest_log_at = earliest.isoformat() if earliest else None
    state.last_scan_at = now.isoformat()
    state.last_error = None
    # Old fingerprints are no longer useful after the log rotation window.
    cutoff = (now - timedelta(days=45)).isoformat()
    for row in cursors.values():
        if row.last_seen_at < cutoff:
            db.delete(row)
    db.commit()


def scan():
    LOCK_PATH.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with LOCK_PATH.open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return
        db = SessionLocal()
        try:
            ingest(db, log_files(LOG_DIRECTORY), datetime.now(timezone.utc))
        except Exception:
            db.rollback()
            try:
                state = db.get(ExternalVisitState, 1)
                if state is None:
                    state = ExternalVisitState(id=1)
                    db.add(state)
                state.last_error = 'Nie udało się odczytać logów lub zapisać statystyk.'
                db.commit()
            except Exception:
                db.rollback()
            print('External visit aggregation failed', flush=True)
        finally:
            db.close()


async def scan_loop():
    while True:
        try:
            await asyncio.to_thread(scan)
        except Exception:
            print('External visit worker failed unexpectedly', flush=True)
        await asyncio.sleep(300)


def build_external_visit_router(get_db, get_current_admin):
    router = APIRouter()

    @router.get('/admin/external-visits')
    def report(date_from: date, date_to: date, db=Depends(get_db), admin=Depends(get_current_admin)):
        if date_to < date_from or (date_to - date_from).days > 3659:
            raise HTTPException(400, 'Wybierz poprawny zakres do 10 lat.')
        state = db.get(ExternalVisitState, 1)
        rows = (db.query(ExternalVisitDaily.path, ExternalVisitDaily.source, func.sum(ExternalVisitDaily.requests))
                .filter(ExternalVisitDaily.day >= date_from, ExternalVisitDaily.day <= date_to)
                .group_by(ExternalVisitDaily.path, ExternalVisitDaily.source).all())
        grouped = {}
        for path, source, count in rows:
            item = grouped.setdefault(path, {'path': path, 'requests': 0, 'sources': []})
            item['requests'] += count
            item['sources'].append({'domain': source, 'requests': count})
        for item in grouped.values():
            item['sources'].sort(key=lambda value: (-value['requests'], value['domain']))
        result = sorted(grouped.values(), key=lambda item: (-item['requests'], item['path']))
        last_scan = datetime.fromisoformat(state.last_scan_at) if state and state.last_scan_at else None
        stale = bool(last_scan and datetime.now(timezone.utc) - last_scan > timedelta(minutes=15))
        return {'date_from': date_from.isoformat(), 'date_to': date_to.isoformat(),
                'requests': sum(item['requests'] for item in result), 'pages': result,
                'earliest_log_at': state.earliest_log_at if state else None,
                'last_scan_at': state.last_scan_at if state else None, 'stale': stale,
                'error': state.last_error if state else 'Oczekiwanie na pierwsze przetworzenie logów.'}
    return router
