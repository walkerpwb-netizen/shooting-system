import asyncio
from datetime import date, datetime, timezone
import gzip
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from fastapi import FastAPI, HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from database import Base
from external_visits import build_external_visit_router, ingest, log_files, parse_line
from models import ExternalVisitCursor, ExternalVisitDaily, ExternalVisitState


def line(target='/shooting-ranges/map', ref='https://l.facebook.com/?sensitive=secret', ua='Mozilla/5.0', when='22/Nov/2026:23:30:00 +0000'):
    return f'192.0.2.123 - - [{when}] "GET {target} HTTP/1.1" 200 123 "{ref}" "{ua}"\n'.encode()


class ExternalVisitTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine('sqlite://', connect_args={'check_same_thread': False}, poolclass=StaticPool)
        Base.metadata.create_all(self.engine, tables=[ExternalVisitDaily.__table__, ExternalVisitCursor.__table__, ExternalVisitState.__table__])
        self.factory = sessionmaker(bind=self.engine, autoflush=False, expire_on_commit=False)
        self.temp = tempfile.TemporaryDirectory()
        self.directory = Path(self.temp.name)
        self.now = datetime(2026, 11, 23, tzinfo=timezone.utc)
        self.addCleanup(self.engine.dispose)
        self.addCleanup(self.temp.cleanup)

    def scan(self):
        with self.factory() as db:
            ingest(db, log_files(self.directory), self.now)

    def test_parser_removes_parameters_and_excludes_nonvisits(self):
        timestamp, entry = parse_line(line('/shooting-ranges/map?secret=abc').decode())
        self.assertEqual(entry, (date(2026, 11, 23), '/shooting-ranges/map', 'l.facebook.com'))
        self.assertIsNotNone(timestamp)
        for raw in (line(ref='-'), line(ref='https://system-strzelecki.pl/'),
                    line(ua='Googlebot/2.1'), line('/shooting-ranges/map?_rsc=123'),
                    line('/profile/private-name'), line(ref='https://192.0.2.123/')):
            self.assertIsNone(parse_line(raw.decode())[1])

    def test_increment_rotation_compression_and_repeat_do_not_duplicate(self):
        active = self.directory / 'access.log'
        active.write_bytes(line())
        self.scan(); self.scan()
        with active.open('ab') as stream: stream.write(line(ref='https://instagram.com/'))
        self.scan()
        active.rename(self.directory / 'access.log.1')
        active.write_bytes(line(ref='https://google.pl/'))
        self.scan()
        rotated = self.directory / 'access.log.1'
        with gzip.open(str(rotated) + '.gz', 'wb') as out: out.write(rotated.read_bytes())
        rotated.unlink()
        self.scan(); self.scan()
        with self.factory() as db:
            rows = db.query(ExternalVisitDaily).all()
            self.assertEqual(sum(row.requests for row in rows), 3)
            self.assertEqual({row.source for row in rows}, {'l.facebook.com', 'instagram.com', 'google.pl'})
            self.assertTrue(all(row.day == date(2026, 11, 23) for row in rows))
            self.assertNotIn('secret', repr([(row.path, row.source) for row in rows]))

    def test_missed_tail_of_compressed_rotated_file_is_imported_once(self):
        active = self.directory / 'access.log'
        active.write_bytes(line())
        self.scan()
        with active.open('ab') as stream: stream.write(line(ref='https://instagram.com/'))
        with gzip.open(self.directory / 'access.log.1.gz', 'wb') as out: out.write(active.read_bytes())
        active.write_bytes(line(ref='https://google.pl/'))
        self.scan(); self.scan()
        with self.factory() as db:
            self.assertEqual(sum(row.requests for row in db.query(ExternalVisitDaily).all()), 3)

    def test_trailing_partial_line_is_waited_for(self):
        active = self.directory / 'access.log'
        content = line()
        active.write_bytes(content[:-4])
        self.scan()
        with active.open('ab') as stream: stream.write(content[-4:])
        self.scan()
        with self.factory() as db:
            self.assertEqual(db.query(ExternalVisitDaily).one().requests, 1)

    def test_rotation_between_discovery_and_open_does_not_duplicate(self):
        active = self.directory / 'access.log'
        rotated = self.directory / 'access.log.1'
        active.write_bytes(line(ref='https://facebook.com/'))
        original_open = Path.open
        rotated_once = False
        def open_after_rotation(path, *args, **kwargs):
            nonlocal rotated_once
            if path == active and args and args[0] == 'rb' and not rotated_once:
                rotated_once = True
                active.rename(rotated)
                active.write_bytes(line(ref='https://instagram.com/'))
            return original_open(path, *args, **kwargs)
        with patch.object(Path, 'open', open_after_rotation):
            with self.factory() as db:
                ingest(db, [active], self.now)
        self.assertTrue(rotated_once)
        self.scan(); self.scan()
        with self.factory() as db:
            rows = db.query(ExternalVisitDaily).all()
            self.assertEqual(sum(row.requests for row in rows), 2)

    def test_failed_scan_can_roll_back_without_partial_counts(self):
        active = self.directory / 'access.log'; active.write_bytes(line()); self.scan()
        with active.open('ab') as stream: stream.write(line(ref='https://instagram.com/'))
        damaged = self.directory / 'access.log.1.gz'; damaged.write_bytes(b'not a gzip file')
        with self.factory() as db:
            with self.assertRaises(gzip.BadGzipFile):
                ingest(db, [active, damaged], self.now)
            db.rollback()
        with self.factory() as db:
            self.assertEqual(sum(row.requests for row in db.query(ExternalVisitDaily).all()), 1)

    def test_admin_endpoint_rejects_unauthorized_and_filters_dates(self):
        active = self.directory / 'access.log'; active.write_bytes(line()); self.scan()
        def get_db():
            with self.factory() as db: yield db
        def deny(): raise HTTPException(status_code=403)
        def allow(): return object()
        async def call(app, query):
            sent = False; messages = []
            async def receive():
                nonlocal sent
                if sent: return {'type': 'http.disconnect'}
                sent = True
                return {'type': 'http.request', 'body': b'', 'more_body': False}
            async def send(message): messages.append(message)
            scope = {'type': 'http', 'asgi': {'version': '3.0'}, 'http_version': '1.1', 'method': 'GET',
                     'scheme': 'https', 'path': '/admin/external-visits', 'raw_path': b'/admin/external-visits',
                     'query_string': query.encode(), 'root_path': '', 'headers': [], 'client': ('127.0.0.1', 1234), 'server': ('test', 443)}
            await app(scope, receive, send)
            status = next(m['status'] for m in messages if m['type'] == 'http.response.start')
            body = b''.join(m.get('body', b'') for m in messages if m['type'] == 'http.response.body')
            return status, json.loads(body)
        query = 'date_from=2026-11-23&date_to=2026-11-23'
        denied = FastAPI(); denied.include_router(build_external_visit_router(get_db, deny))
        self.assertEqual(asyncio.run(call(denied, query))[0], 403)
        allowed = FastAPI(); allowed.include_router(build_external_visit_router(get_db, allow))
        status, data = asyncio.run(call(allowed, query))
        self.assertEqual(status, 200); self.assertEqual(data['requests'], 1)
        self.assertEqual(data['pages'][0]['path'], '/shooting-ranges/map')
        self.assertNotIn('192.0.2.123', repr(data)); self.assertNotIn('secret', repr(data))


if __name__ == '__main__':
    unittest.main()
