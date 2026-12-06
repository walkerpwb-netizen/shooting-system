"""Safely link existing accounts to the administrator-approved PZSS catalog."""
from collections import defaultdict
from difflib import SequenceMatcher

from models import PzssCatalogClub, User


def key(value):
    return (value or "").strip().casefold()


def active_catalog(db):
    return db.query(PzssCatalogClub).filter(PzssCatalogClub.active.is_(True)).order_by(PzssCatalogClub.id).all()


def exact_reconciliation(db, *, apply=False):
    clubs = active_catalog(db)
    if not clubs:
        raise ValueError("Katalog klubów jest pusty")
    by_short = defaultdict(list)
    for club in clubs:
        by_short[key(club.short_name)].append(club)
    users_query = db.query(User).filter(User.catalog_club_id.is_(None))
    if apply:
        users_query = users_query.with_for_update()
    users = users_query.all()
    matched_users = []
    matched_clubs = []
    for user in users:
        if user.account_type == "pzss_club":
            candidates = [c for c in by_short[key(user.pzss_club_short_name)]
                          if c.email and c.license_number
                          and key(c.email) == key(user.email)
                          and key(c.license_number) == key(user.pzss_club_license_number)]
            if len(candidates) == 1 and user.pzss_club_status == "approved":
                matched_clubs.append((user, candidates[0]))
            continue
        if user.no_club or not key(user.club):
            continue
        candidates = by_short[key(user.club)]
        if len(candidates) != 1:
            continue
        # Existing confirmed membership is a separate relationship. If present,
        # only link when its club account is already linked to the same catalog row.
        if user.verified_club_id:
            verified = db.get(User, user.verified_club_id)
            if not verified or verified.catalog_club_id != candidates[0].id:
                continue
        matched_users.append((user, candidates[0]))
    if apply:
        for user, club in matched_users:
            user.catalog_club_id = club.id
            user.club = club.short_name
        for user, club in matched_clubs:
            user.catalog_club_id = club.id
        db.flush()
    return {"users": len(matched_users), "club_accounts": len(matched_clubs)}


def unresolved_groups(db):
    clubs = active_catalog(db)
    by_short = defaultdict(list)
    for club in clubs:
        by_short[key(club.short_name)].append(club)
    groups = {}
    for user in db.query(User).filter(User.catalog_club_id.is_(None)).all():
        if user.account_type == "pzss_club" or user.no_club or not key(user.club):
            continue
        k = key(user.club)
        group = groups.setdefault(k, {"name": (user.club or "").strip(), "count": 0, "membership_count": 0, "users": []})
        group["count"] += 1
        group["membership_count"] += bool(user.verified_club_id)
        group["users"].append({"id": user.id, "name": " ".join(part for part in (user.first_name, user.last_name) if part), "email": user.email or ""})
    result = []
    for k, group in groups.items():
        same = by_short.get(k, [])
        scored = []
        for club in clubs:
            score = max(SequenceMatcher(None, k, key(club.short_name)).ratio(), SequenceMatcher(None, k, key(club.full_name)).ratio())
            if club in same:
                score = 1.0
            if score >= 0.55:
                scored.append((score, club.id))
        scored.sort(key=lambda item: (-item[0], item[1]))
        result.append({**group, "ambiguous": len(same) > 1, "suggested_ids": [club_id for _, club_id in scored[:5]]})
    return sorted(result, key=lambda item: (-item["count"], key(item["name"])))



def unresolved_club_accounts(db):
    clubs = active_catalog(db)
    result = []
    for account in db.query(User).filter(User.account_type == "pzss_club", User.catalog_club_id.is_(None)).all():
        matches = [club for club in clubs if key(club.short_name) == key(account.pzss_club_short_name)]
        result.append({"id": account.id, "name": account.pzss_club_short_name or "", "email": account.email or "",
                       "license_number": account.pzss_club_license_number or "", "status": account.pzss_club_status or "",
                       "candidate_ids": [club.id for club in matches]})
    return sorted(result, key=lambda item: key(item["name"]))


def resolve_group(db, *, source_name, catalog_club_id=None, no_club=False, expected_count=None, user_ids=None):
    if no_club == (catalog_club_id is not None):
        raise ValueError("Wybierz klub albo brak klubu")
    club = None
    if not no_club:
        club = db.query(PzssCatalogClub).filter(PzssCatalogClub.id == catalog_club_id, PzssCatalogClub.active.is_(True)).first()
        if not club:
            raise ValueError("Wybrany klub nie jest dostępny na liście PZSS")
    source_key = key(source_name)
    if not source_key:
        raise ValueError("Brak nazwy do dopasowania")
    users = db.query(User).filter(User.catalog_club_id.is_(None)).with_for_update().all()
    wanted_ids = set(user_ids) if user_ids is not None else None
    selected = [u for u in users if u.account_type != "pzss_club" and not u.no_club and key(u.club) == source_key and (wanted_ids is None or u.id in wanted_ids)]
    if not selected or (wanted_ids is not None and {u.id for u in selected} != wanted_ids) or (expected_count is not None and len(selected) != expected_count):
        raise ValueError("Lista kont zmieniła się; odśwież zestawienie")
    for user in selected:
        if user.verified_club_id:
            verified = db.get(User, user.verified_club_id)
            if no_club or not verified or verified.catalog_club_id != club.id:
                raise ValueError("Istniejące członkostwo wymaga osobnego sprawdzenia")
    for user in selected:
        if no_club:
            user.catalog_club_id = None
            user.club = ""
            user.no_club = 1
            user.verified_club_id = None
            user.club_membership_status = None
            user.license_club_code = ""
        else:
            user.catalog_club_id = club.id
            user.club = club.short_name
    db.flush()
    return len(selected)
