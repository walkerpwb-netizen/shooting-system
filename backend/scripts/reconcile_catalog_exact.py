"""Report or apply exact catalog matches; uncertain entries are never guessed."""
import argparse
import json
import os
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from database import SessionLocal
from catalog_reconciliation import exact_reconciliation, unresolved_groups
from models import User

parser = argparse.ArgumentParser()
parser.add_argument("--apply", action="store_true")
parser.add_argument("--backup", help="New private JSON backup path, required with --apply")
args = parser.parse_args()
if args.apply and not args.backup:
    parser.error("--backup jest wymagane przy --apply")
db = SessionLocal()
try:
    if args.apply:
        users = db.query(User).filter(User.catalog_club_id.is_(None)).with_for_update().all()
        snapshot = [{"id": u.id, "club": u.club, "catalog_club_id": u.catalog_club_id} for u in users]
        fd = os.open(args.backup, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as backup:
            json.dump(snapshot, backup, ensure_ascii=False)
            backup.flush()
            os.fsync(backup.fileno())
    result = exact_reconciliation(db, apply=args.apply)
    if args.apply:
        db.commit()
    else:
        db.rollback()
    remaining = unresolved_groups(db)
    print(f"{'Powiązano' if args.apply else 'Jednoznaczne dopasowania'}: konta użytkowników {result['users']}, konta klubowe {result['club_accounts']}")
    print(f"Pozostało do weryfikacji: {sum(group['count'] for group in remaining)} kont w {len(remaining)} grupach nazw")
    if args.apply:
        print(f"Kopia poprzednich wartości: {args.backup}")
except Exception:
    db.rollback()
    raise
finally:
    db.close()
