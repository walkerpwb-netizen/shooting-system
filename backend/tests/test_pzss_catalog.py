import asyncio
from io import BytesIO
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from fastapi import HTTPException, UploadFile
from openpyxl import Workbook
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from database import Base
from models import PzssCatalogClub, User, Competition
from pzss_catalog_import import parse_club_workbook
from catalog_reconciliation import exact_reconciliation, unresolved_groups, resolve_group

bootstrap = create_engine("sqlite://")
Base.metadata.create_all(bootstrap)
with patch("database.SessionLocal", sessionmaker(bind=bootstrap)):
    import main
bootstrap.dispose()


def workbook(rows):
    book = Workbook()
    sheet = book.active
    sheet.append(["Nazwa skrócona", "licencje", "adres", "wzss", "tel.", "Email", "www"])
    for row in rows:
        sheet.append(row)
    output = BytesIO()
    book.save(output)
    return output.getvalue()


class CatalogTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://")
        Base.metadata.create_all(self.engine)
        self.db = sessionmaker(bind=self.engine, autoflush=False)()
        self.admin = User(email="admin@example.test", role="admin")

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def contents(self, name="7,62 Trzcianka", license_number="LK-1347/2027", email="klub@example.test"):
        return workbook([[name, license_number, "Wielkopolskie", "WZSS Poznań", "123456789", email, "example.test"], ["Pełna nazwa", None, "Trzcianka, Gorzowska 56C"]])

    def upload(self, contents, apply):
        def invoke(apply, token=""):
            return asyncio.run(main.import_pzss_catalog(UploadFile(file=BytesIO(contents), filename="kluby.xlsx"), apply=apply, preview_token=token, admin=self.admin, db=self.db))
        if apply:
            return invoke(True, invoke(False)["preview_token"])
        return invoke(False)

    def test_parser_preserves_all_fields(self):
        club, = parse_club_workbook(self.contents())
        self.assertEqual((club.short_name, club.full_name, club.license_number, club.voivodeship, club.address, club.wzss, club.phone, club.email, club.website), ("7,62 Trzcianka", "Pełna nazwa", "LK-1347/2027", "Wielkopolskie", "Trzcianka, Gorzowska 56C", "WZSS Poznań", "123456789", "klub@example.test", "example.test"))

    def test_local_club_remains_available_and_linked_after_catalog_imports(self):
        local = PzssCatalogClub(short_name="KTSS", full_name="Klub testowy", license_number="LK-TEST", active=True, is_permanent=True)
        self.db.add(local)
        self.db.flush()
        self.db.add(User(email="test@example.test", club="KTSS", catalog_club_id=local.id))
        self.db.commit()
        local_id = local.id
        for pdf_mode in (False, True):
            incoming = parse_club_workbook(self.contents())
            preview = main.apply_pzss_catalog_import(incoming, "test", [], pdf_mode, False, "", self.db)
            self.assertNotIn("KTSS", preview["missing"])
            main.apply_pzss_catalog_import(incoming, "test", [], pdf_mode, True, preview["preview_token"], self.db)
            self.db.expire_all()
            self.assertTrue(self.db.get(PzssCatalogClub, local_id).active)
            self.assertEqual(self.db.query(User).filter_by(email="test@example.test").one().catalog_club_id, local_id)
            self.assertIn(local_id, [club["id"] for club in main.list_pzss_catalog(db=self.db)])

    def test_external_club_with_same_name_does_not_overwrite_local_club(self):
        local = PzssCatalogClub(short_name="KTSS", full_name="Klub testowy", license_number="LK-TEST", active=True, is_permanent=True)
        self.db.add(local)
        self.db.commit()
        local_id = local.id
        preview = self.upload(self.contents(name="KTSS"), False)
        self.assertEqual(preview["added"], ["KTSS"])
        self.upload(self.contents(name="KTSS"), True)
        self.db.expire_all()
        self.assertEqual(self.db.get(PzssCatalogClub, local_id).full_name, "Klub testowy")
        self.assertTrue(self.db.get(PzssCatalogClub, local_id).active)
        self.assertEqual(self.db.query(PzssCatalogClub).filter_by(short_name="KTSS").count(), 2)

    def test_preview_is_read_only_and_update_preserves_identity(self):
        self.assertEqual(self.upload(self.contents(), False)["added"], ["7,62 Trzcianka"])
        self.assertEqual(self.db.query(PzssCatalogClub).count(), 0)
        self.upload(self.contents(), True)
        club = self.db.query(PzssCatalogClub).one()
        user = User(email="member@example.test", club=club.short_name, catalog_club_id=club.id)
        self.db.add(user)
        self.db.commit()
        ident = club.id
        self.upload(self.contents(name="Nowa nazwa", license_number="LK-1347/2028"), True)
        self.db.expire_all()
        self.assertEqual(self.db.query(PzssCatalogClub).one().id, ident)
        self.assertEqual(self.db.query(User).one().club, "Nowa nazwa")

    def test_import_rejects_preview_after_file_or_catalog_changes(self):
        first = self.contents()
        preview = self.upload(first, False)
        changed = self.contents(name="Inny klub")
        with self.assertRaises(HTTPException) as error:
            asyncio.run(main.import_pzss_catalog(UploadFile(file=BytesIO(changed), filename="kluby.xlsx"), apply=True, preview_token=preview["preview_token"], admin=self.admin, db=self.db))
        self.assertEqual(error.exception.status_code, 409)
        self.assertEqual(self.db.query(PzssCatalogClub).count(), 0)

    def test_missing_address_blocks_club_registration(self):
        self.upload(self.contents(email=""), True)
        club = self.db.query(PzssCatalogClub).one()
        data = main.PzssClubRegisterData(catalog_club_id=club.id, license_number=club.license_number, short_name=club.short_name, full_name=club.full_name, email="other@example.test", phone_number="123456789", password="Password1", terms_accepted=True, privacy_policy_accepted=True, results_publication_accepted=True)
        with patch("main.validate_registration_form_integrity"), self.assertRaises(HTTPException):
            main.register_pzss_club(data, db=self.db)

    def test_registration_requires_matching_email_and_license(self):
        self.upload(self.contents(), True)
        club = self.db.query(PzssCatalogClub).one()
        base = dict(catalog_club_id=club.id, license_number=club.license_number, short_name=club.short_name, full_name=club.full_name, email=club.email, phone_number="123456789", password="Password1", terms_accepted=True, privacy_policy_accepted=True, results_publication_accepted=True)
        with patch("main.validate_registration_form_integrity"), patch("main.send_activation_email") as send, patch("main.notify_admin_about_registered_user"):
            for field, value in (("email", "wrong@example.test"), ("license_number", "LK-1347/2026")):
                with self.subTest(field=field), self.assertRaises(HTTPException):
                    main.register_pzss_club(main.PzssClubRegisterData(**{**base, field: value}), db=self.db)
            main.register_pzss_club(main.PzssClubRegisterData(**base), db=self.db)
            self.assertEqual(send.call_args.args[0], club.email)
            registered = self.db.query(User).filter_by(email=club.email).one()
            with self.assertRaises(HTTPException):
                main.admin_activate_user(registered.id, admin=self.admin, db=self.db)

    def test_registration_check_requires_selected_clubs_email_and_detects_verified_account(self):
        self.upload(self.contents(), True)
        club = self.db.query(PzssCatalogClub).one()
        other = PzssCatalogClub(short_name="Inny", full_name="Inny klub", license_number="LK-999/2027", email="inny@example.test", active=True)
        self.db.add(other)
        self.db.commit()
        def check(email):
            return main.check_pzss_club_registration(main.PzssClubRegistrationCheck(catalog_club_id=club.id, email=email), db=self.db)
        self.assertEqual(check(""), {"account_status": None, "email_matches": None})
        self.assertTrue(check(" KLUB@EXAMPLE.TEST ")["email_matches"])
        self.assertFalse(check("inny@example.test")["email_matches"])
        self.assertFalse(check("nieznany@example.test")["email_matches"])
        self.db.add(User(email="konto@example.test", account_type="pzss_club", catalog_club_id=club.id, pzss_club_status="approved"))
        self.db.commit()
        self.assertEqual(check("")["account_status"], "approved")
        data = main.PzssClubRegisterData(catalog_club_id=club.id, license_number=club.license_number, short_name=club.short_name, full_name=club.full_name, email=club.email, password="Password1", terms_accepted=True, privacy_policy_accepted=True, results_publication_accepted=True)
        with patch("main.validate_registration_form_integrity"), self.assertRaises(HTTPException) as error:
            main.register_pzss_club(data, db=self.db)
        self.assertIn("Zaloguj się", error.exception.detail)

    def test_club_phone_is_optional_but_invalid_phone_is_rejected(self):
        self.upload(self.contents(), True)
        club = self.db.query(PzssCatalogClub).one()
        base = dict(catalog_club_id=club.id, license_number=club.license_number, short_name=club.short_name, full_name=club.full_name, email=club.email, password="Password1", terms_accepted=True, privacy_policy_accepted=True, results_publication_accepted=True)
        with patch("main.validate_registration_form_integrity"), patch("main.send_activation_email") as send, patch("main.notify_admin_about_registered_user"):
            with self.assertRaises(HTTPException):
                main.register_pzss_club(main.PzssClubRegisterData(**base, phone_number="123"), db=self.db)
            main.register_pzss_club(main.PzssClubRegisterData(**base), db=self.db)
            self.assertEqual(self.db.query(User).filter_by(email=club.email).one().phone_number, "")
            self.assertEqual(send.call_args.args[0], club.email)

    def test_expired_unactivated_club_account_does_not_block_registration(self):
        self.upload(self.contents(), True)
        club = self.db.query(PzssCatalogClub).one()
        self.db.add(User(email="stare@example.test", account_type="pzss_club", catalog_club_id=club.id, pzss_club_status="pending", is_active=0, activation_token="old", activation_expires_at="2020-01-01T00:00:00+00:00"))
        self.db.commit()
        result = main.check_pzss_club_registration(main.PzssClubRegistrationCheck(catalog_club_id=club.id, email=club.email), db=self.db)
        self.assertIsNone(result["account_status"])
        data = main.PzssClubRegisterData(catalog_club_id=club.id, license_number=club.license_number, short_name=club.short_name, full_name=club.full_name, email=club.email, password="Password1", terms_accepted=True, privacy_policy_accepted=True, results_publication_accepted=True)
        with patch("main.validate_registration_form_integrity"), patch("main.send_activation_email"), patch("main.notify_admin_about_registered_user"):
            main.register_pzss_club(data, db=self.db)
        self.assertIsNone(self.db.query(User).filter_by(email="stare@example.test").first())
        self.assertIsNotNone(self.db.query(User).filter_by(email=club.email).first())

    def test_invalid_email_is_preserved_and_reported(self):
        result = self.upload(self.contents(email="bledny adres"), True)
        self.assertEqual(result["invalid_email"], ["7,62 Trzcianka"])
        self.assertEqual(self.db.query(PzssCatalogClub).one().email, "bledny adres")

    def test_discount_uses_stable_identity_with_comma_in_name(self):
        self.upload(self.contents(), True)
        club = self.db.query(PzssCatalogClub).one()
        data = SimpleNamespace(club_discount_enabled=True, club_discount_amount="10", club_discount_scope="competition", club_discount_clubs="", club_discount_catalog_ids=[club.id])
        config = main.normalize_competition_club_discount(data, self.db)
        event = Competition(**config)
        self.assertTrue(main.configured_club_discount_applies(event, "Nowa nazwa", club.id))
        self.assertFalse(main.configured_club_discount_applies(event, club.short_name, None))

    def test_missing_license_and_duplicate_names_are_distinct_and_stable(self):
        data = workbook([
            ["Ten sam skrót", "", "Region", "Związek", "", "a@example.test", ""],
            ["Pełna nazwa A", None, "Adres A"],
            ["Ten sam skrót", "LK-100/2027", "Region", "Związek", "", "b@example.test", ""],
            ["Pełna nazwa B", None, "Adres B"],
        ])
        preview = self.upload(data, False)
        self.assertEqual(len(preview["added"]), 2)
        self.assertEqual(preview["without_license"], ["Ten sam skrót"])
        self.upload(data, True)
        ids = {c.full_name: c.id for c in self.db.query(PzssCatalogClub).all()}
        self.assertEqual(len(ids), 2)
        self.upload(data, True)
        self.assertEqual(ids, {c.full_name: c.id for c in self.db.query(PzssCatalogClub).all()})
        no_license = self.db.query(PzssCatalogClub).filter_by(full_name="Pełna nazwa A").one()
        form = main.PzssClubRegisterData(catalog_club_id=no_license.id, license_number="", short_name=no_license.short_name, full_name=no_license.full_name, email=no_license.email, phone_number="123456789", password="Password1", terms_accepted=True, privacy_policy_accepted=True, results_publication_accepted=True)
        with patch("main.validate_registration_form_integrity"), self.assertRaises(HTTPException):
            main.register_pzss_club(form, db=self.db)

    def test_reconciliation_only_links_unique_exact_names_and_leaves_ambiguous_for_review(self):
        data = workbook([["Ten sam", "LK-1/2027", "Region", "WZSS", "", "a@example.test"], ["Klub A", None, "Adres A"], ["Ten sam", "LK-2/2027", "Region", "WZSS", "", "b@example.test"], ["Klub B", None, "Adres B"], ["Unikalny", "LK-3/2027", "Region", "WZSS", "", "c@example.test"], ["Klub C", None, "Adres C"]])
        self.upload(data, True)
        users = [User(email="one@example.test", club="UNIKALNY", no_club=0), User(email="two@example.test", club="Ten sam", no_club=0), User(email="three@example.test", club="literówka", no_club=0)]
        self.db.add_all(users)
        self.db.commit()
        report = exact_reconciliation(self.db, apply=True)
        self.db.commit()
        self.assertEqual(report["users"], 1)
        self.assertEqual(users[0].club, "Unikalny")
        self.assertIsNotNone(users[0].catalog_club_id)
        self.assertIsNone(users[1].catalog_club_id)
        self.assertEqual(sum(g["count"] for g in unresolved_groups(self.db)), 2)
        target = self.db.query(PzssCatalogClub).filter_by(full_name="Klub B").one()
        self.assertEqual(resolve_group(self.db, source_name="ten SAM", catalog_club_id=target.id), 1)
        self.assertEqual(users[1].catalog_club_id, target.id)
        self.assertIsNone(users[2].catalog_club_id)

    def test_club_account_requires_approved_status_matching_email_and_license(self):
        self.upload(self.contents(), True)
        existing = User(email="klub@example.test", account_type="pzss_club", pzss_club_short_name="7,62 Trzcianka", pzss_club_license_number="LK-1347/2027", pzss_club_status="approved")
        self.db.add(existing)
        self.db.commit()
        self.assertEqual(exact_reconciliation(self.db, apply=False)["club_accounts"], 1)
        existing.email = "wrong@example.test"
        self.db.flush()
        self.assertEqual(exact_reconciliation(self.db, apply=False)["club_accounts"], 0)
        self.assertIsNone(existing.catalog_club_id)

    def test_review_only_changes_explicitly_selected_accounts(self):
        self.upload(self.contents(), True)
        people = [User(email="a@example.test", club="Błędna nazwa", no_club=0), User(email="b@example.test", club="Błędna nazwa", no_club=0)]
        self.db.add_all(people)
        self.db.commit()
        club = self.db.query(PzssCatalogClub).one()
        with self.assertRaises(ValueError):
            resolve_group(self.db, source_name="Błędna nazwa", catalog_club_id=club.id, expected_count=2, user_ids=[people[0].id])
        self.assertEqual(resolve_group(self.db, source_name="Błędna nazwa", catalog_club_id=club.id, expected_count=1, user_ids=[people[0].id]), 1)
        self.assertEqual(people[0].catalog_club_id, club.id)
        self.assertIsNone(people[1].catalog_club_id)

    def test_reconciliation_preserves_existing_membership(self):
        self.upload(self.contents(), True)
        member = User(email="member@example.test", club="7,62 Trzcianka", no_club=0, verified_club_id=42, club_membership_status="confirmed")
        self.db.add(member)
        self.db.commit()
        self.assertEqual(exact_reconciliation(self.db, apply=True)["users"], 0)
        club = self.db.query(PzssCatalogClub).one()
        with self.assertRaises(ValueError):
            resolve_group(self.db, source_name=member.club, catalog_club_id=club.id)
        self.assertEqual(member.club_membership_status, "confirmed")
        self.assertIsNone(member.catalog_club_id)

    def test_review_can_mark_only_selected_users_as_having_no_club(self):
        users = [User(email="one@example.test", club="Stary wpis", no_club=0, license_club_code="LK-123", club_membership_status="pending"), User(email="two@example.test", club="Stary wpis", no_club=0)]
        self.db.add_all(users)
        self.db.commit()
        count = resolve_group(self.db, source_name="Stary wpis", no_club=True, expected_count=1, user_ids=[users[0].id])
        self.assertEqual(count, 1)
        self.assertEqual((users[0].club, users[0].no_club, users[0].catalog_club_id, users[0].license_club_code, users[0].club_membership_status), ("", 1, None, "", None))
        self.assertEqual((users[1].club, users[1].no_club), ("Stary wpis", 0))
        self.assertEqual(sum(group["count"] for group in unresolved_groups(self.db)), 1)

    def test_no_club_rejects_conflicting_selection_and_existing_membership(self):
        user = User(email="member@example.test", club="Stary wpis", no_club=0, verified_club_id=42, club_membership_status="confirmed")
        self.db.add(user)
        self.db.commit()
        with self.assertRaises(ValueError):
            resolve_group(self.db, source_name=user.club, no_club=True, catalog_club_id=1, user_ids=[user.id])
        with self.assertRaises(ValueError):
            resolve_group(self.db, source_name=user.club, no_club=True, user_ids=[user.id])
        self.assertEqual((user.club, user.no_club, user.club_membership_status), ("Stary wpis", 0, "confirmed"))

    def test_same_license_base_twice_is_rejected(self):
        contents = workbook([["Klub 1", "LK-1/2026"], ["Pełna 1"], ["Klub 2", "LK-1/2027"], ["Pełna 2"]])
        with self.assertRaises(ValueError):
            parse_club_workbook(contents)
