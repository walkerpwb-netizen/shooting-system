import asyncio
from io import BytesIO
import unittest
from unittest.mock import patch

from fastapi import HTTPException, UploadFile
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from database import Base
from models import PzssCatalogClub
from pzss_catalog_pdf import parse_club_pdfs

bootstrap = create_engine("sqlite://")
Base.metadata.create_all(bootstrap)
with patch("database.SessionLocal", sessionmaker(bind=bootstrap)):
    import main
bootstrap.dispose()


def sample_pdf(first, last, total, records):
    """Create a text PDF with the same column and font layout as Safari's export."""
    height = 900
    commands = []
    def put(x, top, value, bold=False, size=14.4):
        safe = value.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        commands.append(f"BT /{'B' if bold else 'R'} {size} Tf 1 0 0 1 {x} {height-top-size} Tm ({safe}) Tj ET")
    for x, label in [(103.5, "Nazwa"), (266.5, "Licencja"), (406.5, "Adres"), (566.5, "WZSS"), (691.5, "Tel."), (806.5, "Email"), (1106.5, "www")]:
        put(x, 120, label, True)
    for offset, (name, full, license_number, address) in enumerate(records):
        top = 220 + offset * 130
        put(87, top, name, True)
        put(87, top + 25, full, size=12)
        if license_number:
            put(250, top, license_number)
        put(390, top, "Region")
        put(390, top + 25, address, size=12)
        put(550, top, "WZSS Test")
        put(675, top, "123 456 789")
        put(790, top, "klub@example.test")
        put(1090, top, "example.test")
    put(72, 790, "Pokaz", True)
    put(1100, 790, f"{first}-{last} / {total}", True)
    stream = "\n".join(commands).encode("ascii")
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1440 900] /Resources << /Font << /R 4 0 R /B 5 0 R >> >> /Contents 6 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
        b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream",
    ]
    output = bytearray(b"%PDF-1.4\n")
    offsets = []
    for index, obj in enumerate(objects, 1):
        offsets.append(len(output))
        output.extend(f"{index} 0 obj\n".encode() + obj + b"\nendobj\n")
    xref = len(output)
    output.extend(f"xref\n0 {len(objects)+1}\n0000000000 65535 f \n".encode())
    for offset in offsets:
        output.extend(f"{offset:010d} 00000 n \n".encode())
    output.extend(f"trailer\n<< /Size {len(objects)+1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode())
    return bytes(output)


class PdfCatalogTests(unittest.TestCase):
    def setUp(self):
        self.first = sample_pdf(1, 2, 3, [("KLUB", "Klub A", "LK-1/2027", "Miasto 1"), ("KLUB", "Klub B", "", "Miasto 2")])
        self.last = sample_pdf(3, 3, 3, [("INNY", "Klub C", "LK-2/2027", "Miasto 3")])

    def test_complete_pages_can_arrive_out_of_order_and_unlicensed_are_omitted(self):
        clubs, omitted = parse_club_pdfs([("last.pdf", self.last), ("first.pdf", self.first)])
        self.assertEqual([club.license_number for club in clubs], ["LK-1/2027", "LK-2/2027"])
        self.assertEqual(omitted, ["KLUB"])
        self.assertEqual((clubs[0].short_name, clubs[0].full_name, clubs[0].address, clubs[0].email), ("KLUB", "Klub A", "Miasto 1", "klub@example.test"))

    def test_incomplete_duplicate_and_inconsistent_sets_are_rejected(self):
        for files in ([('first.pdf', self.first)], [('first.pdf', self.first), ('duplicate.pdf', self.first), ('last.pdf', self.last)], [('first.pdf', self.first), ('last.pdf', sample_pdf(3, 3, 4, [("INNY", "Klub C", "LK-2/2027", "Miasto 3")]))]):
            with self.subTest(count=len(files)), self.assertRaises(ValueError):
                parse_club_pdfs(files)

    def test_invalid_row_count_and_duplicate_licenses_are_rejected(self):
        with self.assertRaises(ValueError):
            parse_club_pdfs([('invalid.pdf', sample_pdf(1, 2, 2, [("KLUB", "Klub A", "LK-1/2027", "Miasto 1")]))])
        duplicate = sample_pdf(3, 3, 3, [("INNY", "Klub C", "LK-1/2027", "Miasto 3")])
        with self.assertRaises(ValueError):
            parse_club_pdfs([('first.pdf', self.first), ('last.pdf', duplicate)])

    def test_preview_and_approval_preserve_licensed_id_and_deactivate_unlicensed(self):
        engine = create_engine("sqlite://")
        Base.metadata.create_all(engine)
        db = sessionmaker(bind=engine, autoflush=False)()
        db.add_all([
            PzssCatalogClub(id=10, short_name="KLUB", full_name="Klub A", license_number="LK-1/2027", address="Miasto 1", active=True),
            PzssCatalogClub(id=11, short_name="KLUB", full_name="Klub B", license_number="", address="Miasto 2", active=True),
        ])
        db.commit()
        def upload(apply=False, token="", last=None):
            files = [UploadFile(filename="first.pdf", file=BytesIO(self.first)), UploadFile(filename="last.pdf", file=BytesIO(last or self.last))]
            return asyncio.run(main.import_pzss_catalog_pdfs(files=files, apply=apply, preview_token=token, admin=None, db=db))
        preview = upload()
        self.assertEqual([(club["short_name"], club["license_number"]) for club in preview["added_details"]], [("INNY", "LK-2/2027")])
        self.assertEqual(preview["without_license"], ["KLUB"])
        self.assertEqual(preview["missing"], ["KLUB"])
        self.assertEqual(preview["missing_details"], [{"id": 11, "short_name": "KLUB", "license_number": "", "address": "Miasto 2"}])
        self.assertTrue(preview["skipped_without_license"])
        self.assertTrue(any(change["field"] == "email" for change in preview["changed_details"][0]["changes"]))
        self.assertEqual(db.get(PzssCatalogClub, 11).active, True)
        changed = sample_pdf(3, 3, 3, [("INNY", "Klub D", "LK-2/2027", "Miasto 3")])
        with self.assertRaises(HTTPException) as error:
            upload(True, preview["preview_token"], changed)
        self.assertEqual(error.exception.status_code, 409)
        upload(True, preview["preview_token"])
        db.expire_all()
        self.assertTrue(db.get(PzssCatalogClub, 10).active)
        self.assertFalse(db.get(PzssCatalogClub, 11).active)
        self.assertEqual(db.get(PzssCatalogClub, 10).license_number, "LK-1/2027")
        db.close()
        engine.dispose()
