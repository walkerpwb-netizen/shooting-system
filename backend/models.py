from sqlalchemy import Boolean, Column, Date, Float, Index, Integer, LargeBinary, String, ForeignKey, Text, UniqueConstraint

from database import Base


class User(Base):
    __tablename__ = "users"

    id = Column(
        Integer,
        primary_key=True,
        index=True,
    )

    email = Column(
        String,
        unique=True,
        index=True,
    )

    hashed_password = Column(
        String
    )

    role = Column(
        String,
        default="user",
    )

    roles = Column(
        String,
        nullable=True,
    )

    is_active = Column(
        Integer,
        default=0,
    )

    created_at = Column(
        String,
        nullable=True,
    )

    activated_at = Column(
        String,
        nullable=True,
    )

    shooter_since = Column(
        String,
        nullable=True,
    )

    activation_token = Column(
        String,
        nullable=True,
    )

    activation_expires_at = Column(
        String,
        nullable=True,
    )

    password_reset_token = Column(
        String,
        nullable=True,
    )

    password_reset_expires_at = Column(
        String,
        nullable=True,
    )

    password_reset_required = Column(
        Integer,
        default=0,
    )

    refresh_token_version = Column(
        Integer,
        default=0,
        nullable=False,
    )

    first_name = Column(
        String,
        nullable=True,
    )

    last_name = Column(
        String,
        nullable=True,
    )

    license_number = Column(
        String,
        nullable=True,
    )

    license_uuid = Column(
        String,
        nullable=True,
    )

    license_club_code = Column(
        String,
        nullable=True,
    )

    judge_license_number = Column(
        String,
        nullable=True,
    )

    judge_license_number_key = Column(
        String,
        unique=True,
        index=True,
        nullable=True,
    )

    judge_license_valid_until = Column(
        String,
        nullable=True,
    )

    club = Column(
        String,
        nullable=True,
    )

    no_club = Column(
        Integer,
        default=0,
    )

    no_license = Column(
        Integer,
        default=0,
    )

    voivodeship = Column(
        String,
        nullable=True,
    )

    birth_date = Column(
        String,
        nullable=True,
    )

    phone_number = Column(
        String,
        nullable=True,
    )

    last_seen = Column(
        String,
        nullable=True,
    )

    requested_role = Column(
        String,
        nullable=True,
    )

    organizer_name = Column(
        String,
        nullable=True,
    )

    organizer_name_key = Column(
        String,
        unique=True,
        index=True,
        nullable=True,
    )

    premium_until = Column(
        String,
        nullable=True,
    )

    premium_shooter_paid_until = Column(String, nullable=True)
    premium_organizer_paid_until = Column(String, nullable=True)

    premium_disabled = Column(
        Integer,
        default=0,
        nullable=False,
        server_default="0",
    )

    premium_organizer_disabled = Column(
        Integer,
        default=0,
        nullable=False,
        server_default="0",
    )

    profile_photo_url = Column(
        String,
        nullable=True,
    )

    account_type = Column(
        String,
        default="user",
        index=True,
    )

    pzss_club_short_name = Column(
        String,
        nullable=True,
    )

    pzss_club_full_name = Column(
        String,
        nullable=True,
    )

    pzss_club_license_number = Column(
        String,
        nullable=True,
    )

    pzss_club_status = Column(
        String,
        nullable=True,
        index=True,
    )

    verified_club_id = Column(
        Integer,
        ForeignKey("users.id"),
        nullable=True,
        index=True,
    )

    catalog_club_id = Column(Integer, ForeignKey("pzss_catalog_clubs.id"), nullable=True, index=True)

    club_membership_status = Column(
        String,
        nullable=True,
    )


class PremiumOrder(Base):
    __tablename__ = "premium_orders"

    id = Column(String(32), primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    package = Column(String(20), nullable=False)
    period = Column(String(10), nullable=False)
    duration_days = Column(Integer, nullable=True)
    amount = Column(String(20), nullable=False)
    currency = Column(String(3), nullable=False)
    environment = Column(String(10), nullable=False)
    service_id = Column(String(10), nullable=False)
    status = Column(String(20), nullable=False)
    remote_id = Column(String(20), nullable=True)
    created_at = Column(String, nullable=False)
    paid_at = Column(String, nullable=True)
    terms_version = Column(String(30), nullable=False)
    terms_accepted_at = Column(String, nullable=False)
    offer_snapshot = Column(Text, nullable=False)
    entitlement_starts_at = Column(String, nullable=True)
    entitlement_ends_at = Column(String, nullable=True)
    entitlements_applied_at = Column(String, nullable=True)
    competition_id = Column(Integer, ForeignKey("competitions.id", ondelete="SET NULL"), nullable=True, index=True)
    publication_granted_at = Column(String, nullable=True)
    early_start_requested = Column(Integer, nullable=False, default=0, server_default="0")
    service_starts_at = Column(String, nullable=True)
    service_ends_at = Column(String, nullable=True)
    gateway_valid_until = Column(String, nullable=True)
    provider_closed_at = Column(String, nullable=True)
    cancel_message_id = Column(String(32), nullable=True)
    last_status_check_at = Column(String, nullable=True)
    contract_snapshot = Column(Text, nullable=True)
    request_id = Column(String(36), nullable=True, unique=True)
    refunded_at = Column(String, nullable=True)
    refund_requested_at = Column(String, nullable=True)
    refund_requested_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    service_schedule_history = Column(Text, nullable=True)


class PremiumNotification(Base):
    __tablename__ = "premium_notifications"
    id = Column(Integer, primary_key=True)
    digest = Column(String(64), nullable=False, unique=True)
    environment = Column(String(10), nullable=False)
    service_id = Column(String(10), nullable=False)
    order_reference = Column(String(32), nullable=False)
    remote_id = Column(String(20), nullable=False)
    payment_status = Column(String(20), nullable=False)
    confirmation = Column(String(25), nullable=False)
    first_seen_at = Column(String, nullable=False)
    last_seen_at = Column(String, nullable=False)
    deliveries = Column(Integer, nullable=False, default=1)


class PremiumMailOutbox(Base):
    __tablename__ = "premium_mail_outbox"
    id = Column(Integer, primary_key=True)
    order_id = Column(String(32), ForeignKey("premium_orders.id", ondelete="SET NULL"), nullable=True, unique=True)
    recipient = Column(String(255), nullable=False)
    subject = Column(String(255), nullable=False)
    body = Column(Text, nullable=False)
    created_at = Column(String, nullable=False)
    sent_at = Column(String, nullable=True)
    attempted_at = Column(String, nullable=True)
    attempts = Column(Integer, nullable=False, default=0)
    error = Column(String(255), nullable=True)


class PremiumRefund(Base):
    __tablename__ = "premium_refunds"
    id = Column(String(32), primary_key=True)
    order_id = Column(String(32), ForeignKey("premium_orders.id", ondelete="SET NULL"), nullable=True)
    receipt_id = Column(Integer, ForeignKey("autopay_receipts.id", ondelete="SET NULL"), nullable=True)
    remote_id = Column(String(20), nullable=False)
    environment = Column(String(10), nullable=False)
    amount_grosz = Column(Integer, nullable=False)
    status = Column(String(20), nullable=False)
    provider_status = Column(String(100), nullable=True)
    provider_remote_id = Column(String(100), nullable=True)
    created_at = Column(String, nullable=False)
    updated_at = Column(String, nullable=False)
    last_checked_at = Column(String, nullable=True)
    error = Column(String(255), nullable=True)


class AutopayReceipt(Base):
    __tablename__ = "autopay_receipts"
    __table_args__ = (
        UniqueConstraint("environment", "service_id", "remote_id", name="uq_autopay_receipt_transaction"),
        Index("ix_autopay_receipts_environment_paid_on", "environment", "paid_on"),
    )

    id = Column(Integer, primary_key=True)
    duration_days = Column(Integer, nullable=True)
    order_id = Column(String(32), ForeignKey("premium_orders.id", ondelete="SET NULL"), nullable=True)
    order_reference = Column(String(32), nullable=False)
    service_id = Column(String(10), nullable=False)
    remote_id = Column(String(20), nullable=False)
    environment = Column(String(10), nullable=False)
    amount_grosz = Column(Integer, nullable=False)
    estimated_fee_grosz = Column(Integer, nullable=False)
    fee_tariff = Column(String(100), nullable=False)
    currency = Column(String(3), nullable=False)
    paid_on = Column(Date, nullable=False)
    paid_at = Column(String, nullable=False)
    provider_payment_date = Column(String(14), nullable=False)
    recorded_at = Column(String, nullable=False)
    package = Column(String(20), nullable=False)
    period = Column(String(10), nullable=False)
    payer_name = Column(String(255), nullable=False)
    payer_email = Column(String(255), nullable=False)


class AppSetting(Base):
    __tablename__ = "app_settings"

    id = Column(
        Integer,
        primary_key=True,
        index=True,
    )

    key = Column(
        String,
        unique=True,
        index=True,
        nullable=False,
    )

    value = Column(
        String,
        nullable=False,
    )


class PushSubscription(Base):
    __tablename__ = "push_subscriptions"
    __table_args__ = (
        UniqueConstraint("user_id", "device_id", name="uq_push_subscriptions_user_device"),
    )

    id = Column(
        Integer,
        primary_key=True,
        index=True,
    )

    user_id = Column(
        Integer,
        ForeignKey("users.id"),
        nullable=False,
        index=True,
    )

    device_id = Column(
        String,
        nullable=False,
        index=True,
    )

    device_name = Column(
        String,
        nullable=True,
    )

    platform = Column(
        String,
        nullable=True,
    )

    browser = Column(
        String,
        nullable=True,
    )

    login_source = Column(
        String,
        nullable=True,
    )

    push_status = Column(
        String,
        default="unknown",
        nullable=False,
        index=True,
    )

    endpoint = Column(
        Text,
        nullable=True,
    )

    p256dh_key = Column(
        Text,
        nullable=True,
    )

    auth_key = Column(
        Text,
        nullable=True,
    )

    user_agent = Column(
        Text,
        nullable=True,
    )

    created_at = Column(
        String,
        nullable=True,
    )

    updated_at = Column(
        String,
        nullable=True,
    )

    last_seen_at = Column(
        String,
        nullable=True,
    )

    last_subscribed_at = Column(
        String,
        nullable=True,
    )

    disabled_at = Column(
        String,
        nullable=True,
    )


class PushPreference(Base):
    __tablename__ = "push_preferences"
    __table_args__ = (
        UniqueConstraint("user_id", name="uq_push_preferences_user_id"),
    )

    id = Column(
        Integer,
        primary_key=True,
        index=True,
    )

    user_id = Column(
        Integer,
        ForeignKey("users.id"),
        nullable=False,
        index=True,
    )

    new_events = Column(
        Integer,
        default=1,
        nullable=False,
        server_default="1",
    )

    my_event_cancelled = Column(
        Integer,
        default=1,
        nullable=False,
        server_default="1",
    )

    my_event_started = Column(
        Integer,
        default=1,
        nullable=False,
        server_default="1",
    )

    organizer_participant_changes = Column(
        Integer,
        default=0,
        nullable=False,
        server_default="0",
    )

    created_at = Column(
        String,
        nullable=True,
    )

    updated_at = Column(
        String,
        nullable=True,
    )


class AdDailyStat(Base):
    __tablename__ = "ad_daily_stats"
    __table_args__ = (
        UniqueConstraint("date", "slot", "device", name="uq_ad_daily_stats_date_slot_device"),
    )

    id = Column(
        Integer,
        primary_key=True,
        index=True,
    )

    date = Column(
        String,
        nullable=False,
        index=True,
    )

    slot = Column(
        String,
        nullable=False,
        index=True,
    )

    device = Column(
        String,
        nullable=False,
        index=True,
    )

    impressions = Column(
        Integer,
        nullable=False,
        default=0,
        server_default="0",
    )

    clicks = Column(
        Integer,
        nullable=False,
        default=0,
        server_default="0",
    )

    updated_at = Column(
        String,
        nullable=True,
    )


class ShootingRangeSubmission(Base):
    __tablename__ = "shooting_range_submissions"

    id = Column(
        Integer,
        primary_key=True,
        index=True,
    )

    name = Column(
        String,
        nullable=False,
    )

    phone = Column(
        String,
        nullable=False,
    )

    website = Column(
        String,
        nullable=False,
    )

    address = Column(
        Text,
        nullable=True,
    )

    latitude = Column(
        Float,
        nullable=True,
    )

    longitude = Column(
        Float,
        nullable=True,
    )

    source_range_id = Column(
        String,
        nullable=True,
        index=True,
    )

    submitted_by_user_id = Column(
        Integer,
        nullable=True,
        index=True,
    )

    submitted_by_email = Column(
        String,
        nullable=True,
    )

    submitted_by_name = Column(
        String,
        nullable=True,
    )

    status = Column(
        String,
        default="pending",
        index=True,
        nullable=False,
    )

    created_at = Column(
        String,
        nullable=False,
        index=True,
    )

    reviewed_at = Column(
        String,
        nullable=True,
    )

    reviewed_by = Column(
        String,
        nullable=True,
    )


class GunShop(Base):
    __tablename__ = "gun_shops"

    id = Column(Integer, primary_key=True)
    name = Column(String(180), nullable=False)
    phone = Column(String(60), nullable=False, default="")
    website = Column(String(300), nullable=False, default="")
    address = Column(String(500), nullable=False, default="")
    latitude = Column(Float, nullable=True)
    longitude = Column(Float, nullable=True)
    license_source = Column(String(500), nullable=False, default="")
    is_published = Column(Boolean, nullable=False, default=False)
    identity_key = Column(String(64), nullable=True, unique=True)
    created_at = Column(String, nullable=False)
    updated_at = Column(String, nullable=False)
    updated_by = Column(String, nullable=False)


class GunShopSubmission(Base):
    __tablename__ = "gun_shop_submissions"

    id = Column(Integer, primary_key=True)
    source_shop_id = Column(Integer, nullable=True)
    approved_shop_id = Column(Integer, nullable=True)
    name = Column(String(180), nullable=False)
    phone = Column(String(60), nullable=False, default="")
    website = Column(String(300), nullable=False, default="")
    address = Column(String(500), nullable=False, default="")
    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)
    license_source = Column(String(500), nullable=False, default="")
    submitted_by_email = Column(String, nullable=False)
    submitted_by_name = Column(String, nullable=False)
    status = Column(String(20), nullable=False, default="pending")
    created_at = Column(String, nullable=False)
    reviewed_at = Column(String, nullable=True)
    reviewed_by = Column(String, nullable=True)


class ShootingRange(Base):
    __tablename__ = "shooting_ranges"

    id = Column(
        Integer,
        primary_key=True,
        index=True,
    )

    range_id = Column(
        String,
        unique=True,
        index=True,
        nullable=False,
    )

    name = Column(
        String,
        nullable=False,
    )

    phone = Column(
        String,
        nullable=False,
    )

    website = Column(
        String,
        nullable=False,
    )

    address = Column(
        Text,
        nullable=True,
    )

    latitude = Column(
        Float,
        nullable=False,
    )

    longitude = Column(
        Float,
        nullable=False,
    )

    created_at = Column(
        String,
        nullable=False,
        index=True,
    )

    updated_at = Column(
        String,
        nullable=False,
    )

    updated_by = Column(
        String,
        nullable=True,
    )


class ExternalVisitDaily(Base):
    __tablename__ = "external_visit_daily"
    __table_args__ = (UniqueConstraint("day", "path", "source", name="uq_external_visit_daily"),)

    id = Column(Integer, primary_key=True)
    day = Column(Date, nullable=False, index=True)
    path = Column(String(255), nullable=False)
    source = Column(String(253), nullable=False)
    requests = Column(Integer, nullable=False)


class ExternalVisitCursor(Base):
    __tablename__ = "external_visit_cursors"

    file_key = Column(String(100), primary_key=True)
    offset = Column(Integer, nullable=False)
    digest = Column(String(64), nullable=False)
    last_seen_at = Column(String(40), nullable=False)


class ExternalVisitState(Base):
    __tablename__ = "external_visit_state"

    id = Column(Integer, primary_key=True)
    earliest_log_at = Column(String(40), nullable=True)
    last_scan_at = Column(String(40), nullable=True)
    last_error = Column(String(255), nullable=True)


class MetaNewsPost(Base):
    __tablename__ = "meta_news_posts"
    __table_args__ = (UniqueConstraint("source", "source_id", name="uq_meta_news_source_id"),)

    id = Column(Integer, primary_key=True)
    source = Column(String(16), nullable=False)
    source_id = Column(String(128), nullable=False)
    text = Column(Text, nullable=False)
    published_at = Column(String(40), nullable=False, index=True)
    permalink = Column(Text, nullable=False)
    media_json = Column(Text, nullable=False, default="[]")
    missing_count = Column(Integer, nullable=False, default=0)


class MetaNewsStatus(Base):
    __tablename__ = "meta_news_status"

    source = Column(String(16), primary_key=True)
    last_attempt_at = Column(String(40), nullable=True)
    last_success_at = Column(String(40), nullable=True)
    error = Column(String(255), nullable=True)
    failures = Column(Integer, nullable=False, default=0)
    alert_sent = Column(Boolean, nullable=False, default=False)
    data_access_expires_at = Column(String(40), nullable=True)
    token_expires_at = Column(String(40), nullable=True)


class HomePost(Base):
    __tablename__ = "home_posts"

    id = Column(
        Integer,
        primary_key=True,
        index=True,
    )

    description = Column(
        Text,
        nullable=False,
    )

    image_url = Column(
        String,
        nullable=False,
    )

    created_at = Column(
        String,
        nullable=False,
        index=True,
    )

    created_by = Column(
        String,
        nullable=False,
    )


class PublicOrganizer(Base):
    __tablename__ = "public_organizers"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False)
    name = Column(String(200), nullable=False, default="")
    description = Column(Text, nullable=False, default="")
    published = Column(Boolean, nullable=False, default=False)


class PzssCommunique(Base):
    __tablename__ = "pzss_communiques"

    competition_id = Column(Integer, ForeignKey("competitions.id", ondelete="CASCADE"), primary_key=True)
    pdf = Column(LargeBinary, nullable=False)


class Competition(Base):
    __tablename__ = "competitions"

    public_organizer_id = Column(Integer, ForeignKey("public_organizers.id", ondelete="SET NULL"), nullable=True, index=True)
    shooting_range_id = Column(Integer, ForeignKey("shooting_ranges.id", ondelete="SET NULL"), nullable=True, index=True)

    id = Column(
        Integer,
        primary_key=True,
        index=True,
    )

    name = Column(
        String,
        nullable=False,
    )

    date = Column(
        String,
        nullable=False,
    )

    location = Column(
        String,
        nullable=False,
    )

    description = Column(
        Text,
        nullable=True,
    )

    latitude = Column(
        Float,
        nullable=True,
    )

    longitude = Column(
        Float,
        nullable=True,
    )

    entry_fee = Column(
        String,
        nullable=True,
    )

    organizer_full_name = Column(
        String,
        nullable=True,
    )

    organizer_logo = Column(
        String,
        nullable=True,
    )

    sponsors = Column(
        String,
        nullable=True,
    )

    sponsor_logo = Column(
        String,
        nullable=True,
    )

    participant_limit = Column(
        Integer,
        nullable=True,
    )

    registration_deadline = Column(
        String,
        nullable=True,
    )

    min_participants = Column(
        Integer,
        nullable=True,
    )

    pzss_license_calendar = Column(
        Integer,
        default=0,
        nullable=False,
        server_default="0",
    )

    requires_licensed_judge = Column(
        Integer,
        default=1,
        nullable=False,
        server_default="1",
    )

    club_discount_enabled = Column(
        Integer,
        default=0,
        nullable=False,
        server_default="0",
    )

    club_discount_scope = Column(
        String,
        default="competition",
        nullable=False,
        server_default="competition",
    )

    club_discount_amount = Column(
        String,
        nullable=True,
    )

    club_discount_clubs = Column(
        Text,
        nullable=True,
    )
    club_discount_catalog_ids = Column(Text, nullable=True)

    event_type = Column(
        String,
        default="competition",
        nullable=False,
        server_default="competition",
    )

    status = Column(
        String,
        default="draft",
    )

    completed_at = Column(
        String,
        nullable=True,
    )

    created_by = Column(
        String,
        nullable=False,
    )


class Discipline(Base):
    __tablename__ = "disciplines"

    id = Column(
        Integer,
        primary_key=True,
        index=True,
    )

    competition_id = Column(
        Integer,
        ForeignKey("competitions.id"),
        nullable=False,
    )

    name = Column(
        String,
        nullable=False,
    )

    description = Column(
        String,
        nullable=True,
    )

    scoring_type = Column(
        String,
        nullable=False,
    )

    discipline_type = Column(
        String,
        nullable=False,
        default="",
        server_default="",
    )

    shots_count = Column(
        Integer,
        nullable=False,
    )

    trap_variant = Column(
        String,
        nullable=True,
    )

    trap_series_count = Column(
        Integer,
        nullable=True,
    )

    clay_variant = Column(
        String,
        nullable=True,
    )

    clay_series_count = Column(
        Integer,
        nullable=True,
    )

    ammo_type = Column(
        String,
        nullable=True,
    )

    ammo_price = Column(
        String,
        nullable=True,
    )

    clay_price = Column(
        String,
        nullable=True,
    )

    entry_fee = Column(
        String,
        nullable=True,
    )

    fixed_power_factor = Column(
        String,
        nullable=True,
    )

    fixed_division = Column(
        String,
        nullable=True,
    )

    one_hand_bonus_enabled = Column(
        Integer,
        nullable=False,
        default=0,
        server_default="0",
    )

    display_order = Column(
        Integer,
        nullable=False,
        default=0,
        server_default="0",
    )


class CompetitionParticipant(Base):
    __tablename__ = "competition_participants"

    id = Column(
        Integer,
        primary_key=True,
        index=True,
    )

    competition_id = Column(
        Integer,
        ForeignKey("competitions.id"),
        nullable=False,
    )

    user_email = Column(
        String,
        nullable=False,
    )

    first_name = Column(
        String,
        nullable=True,
    )

    last_name = Column(
        String,
        nullable=True,
    )

    license_number = Column(
        String,
        nullable=True,
    )

    club = Column(
        String,
        nullable=True,
    )
    catalog_club_id = Column(Integer, ForeignKey("pzss_catalog_clubs.id"), nullable=True)

    birth_date = Column(
        String,
        nullable=True,
    )

    entry_type = Column(
        String,
        default="shooter",
    )

    is_head_judge = Column(
        Integer,
        default=0,
    )

    total_fee = Column(
        String,
        nullable=True,
    )

    checked_in = Column(
        Integer,
        default=0,
    )

    checked_in_at = Column(
        String,
        nullable=True,
    )

    paid = Column(
        Integer,
        default=0,
    )

    paid_at = Column(
        String,
        nullable=True,
    )


class ParticipantDiscipline(Base):
    __tablename__ = "participant_disciplines"

    id = Column(
        Integer,
        primary_key=True,
        index=True,
    )

    participant_id = Column(
        Integer,
        ForeignKey("competition_participants.id"),
        nullable=False,
    )

    discipline_id = Column(
        Integer,
        ForeignKey("disciplines.id"),
        nullable=False,
    )

    ammo_type = Column(
        String,
        nullable=False,
    )

    division = Column(
        String,
        nullable=True,
    )

    power_factor = Column(
        String,
        nullable=True,
    )

    squad_group_number = Column(
        Integer,
        nullable=True,
    )

    squad_position = Column(
        Integer,
        nullable=True,
    )


class JudgeInvitation(Base):
    __tablename__ = "judge_invitations"

    id = Column(
        Integer,
        primary_key=True,
        index=True,
    )

    competition_id = Column(
        Integer,
        ForeignKey("competitions.id"),
        nullable=False,
    )

    judge_email = Column(
        String,
        nullable=False,
    )

    discipline_id = Column(
        Integer,
        ForeignKey("disciplines.id"),
        nullable=True,
    )

    is_head_judge = Column(
        Integer,
        default=0,
    )


class DisciplineResult(Base):
    __tablename__ = "discipline_results"
    __table_args__ = (
        Index(
            "uq_discipline_results_participant_discipline",
            "participant_id", "discipline_id", unique=True,
        ),
    )

    id = Column(
        Integer,
        primary_key=True,
        index=True,
    )

    competition_id = Column(
        Integer,
        ForeignKey("competitions.id"),
        nullable=False,
    )

    discipline_id = Column(
        Integer,
        ForeignKey("disciplines.id"),
        nullable=False,
    )

    participant_id = Column(
        Integer,
        ForeignKey("competition_participants.id"),
        nullable=False,
    )

    judge_email = Column(
        String,
        nullable=False,
    )

    points = Column(
        String,
        nullable=False,
    )

    result_data = Column(
        Text,
        nullable=True,
    )


class CompetitionStage(Base):
    __tablename__ = "competition_stages"
    __table_args__ = (
        UniqueConstraint(
            "discipline_id",
            "stage_number",
            name="uq_competition_stages_discipline_stage_number",
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    competition_id = Column(Integer, ForeignKey("competitions.id"), nullable=False, index=True)
    discipline_id = Column(Integer, ForeignKey("disciplines.id"), nullable=False, index=True)
    stage_number = Column(Integer, nullable=False)
    name = Column(String, nullable=False)
    stage_type = Column(String, nullable=False, default="short", server_default="short")
    briefing = Column(Text, nullable=True)
    notes = Column(Text, nullable=True)
    min_rounds = Column(Integer, nullable=False, default=0, server_default="0")
    max_points = Column(Integer, nullable=False, default=0, server_default="0")
    paper_targets = Column(Integer, nullable=False, default=0, server_default="0")
    mini_paper_targets = Column(Integer, nullable=False, default=0, server_default="0")
    classic_targets = Column(Integer, nullable=False, default=0, server_default="0")
    paper_no_shoots = Column(Integer, nullable=False, default=0, server_default="0")
    moving_targets = Column(Integer, nullable=False, default=0, server_default="0")
    swingers = Column(Integer, nullable=False, default=0, server_default="0")
    drop_turners = Column(Integer, nullable=False, default=0, server_default="0")
    poppers = Column(Integer, nullable=False, default=0, server_default="0")
    mini_poppers = Column(Integer, nullable=False, default=0, server_default="0")
    plates = Column(Integer, nullable=False, default=0, server_default="0")
    mini_plates = Column(Integer, nullable=False, default=0, server_default="0")
    steel_no_shoots = Column(Integer, nullable=False, default=0, server_default="0")
    popper_points = Column(Integer, nullable=False, default=5, server_default="5")
    mini_popper_points = Column(Integer, nullable=False, default=5, server_default="5")
    plate_points = Column(Integer, nullable=False, default=5, server_default="5")
    mini_plate_points = Column(Integer, nullable=False, default=5, server_default="5")
    paper_required_hits = Column(Integer, nullable=False, default=0, server_default="0")
    penalty_miss = Column(String, nullable=False, default="-10", server_default="-10")
    penalty_no_shoot = Column(String, nullable=False, default="-10", server_default="-10")
    penalty_procedural = Column(String, nullable=False, default="-10", server_default="-10")
    penalty_ftsa = Column(String, nullable=False, default="-10", server_default="-10")
    penalty_extra_shot = Column(String, nullable=False, default="-10", server_default="-10")
    penalty_extra_hit = Column(String, nullable=False, default="-10", server_default="-10")
    custom_penalties_json = Column(Text, nullable=True)
    created_at = Column(String, nullable=True)
    updated_at = Column(String, nullable=True)


class StageScore(Base):
    __tablename__ = "stage_scores"
    __table_args__ = (
        UniqueConstraint(
            "stage_id",
            "competitor_id",
            name="uq_stage_scores_stage_competitor",
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    stage_id = Column(Integer, ForeignKey("competition_stages.id"), nullable=False, index=True)
    competition_id = Column(Integer, ForeignKey("competitions.id"), nullable=False, index=True)
    discipline_id = Column(Integer, ForeignKey("disciplines.id"), nullable=False, index=True)
    competitor_id = Column(Integer, ForeignKey("competition_participants.id"), nullable=False, index=True)
    shooter_id = Column(Integer, ForeignKey("users.id"), nullable=True, index=True)
    squad_id = Column(Integer, nullable=True)
    division = Column(String, nullable=True)
    power_factor = Column(String, nullable=False, default="minor", server_default="minor")
    time_seconds = Column(String, nullable=False)
    hits_a = Column(Integer, nullable=False, default=0, server_default="0")
    hits_c = Column(Integer, nullable=False, default=0, server_default="0")
    hits_d = Column(Integer, nullable=False, default=0, server_default="0")
    paper_misses = Column(Integer, nullable=False, default=0, server_default="0")
    steel_hits = Column(Integer, nullable=False, default=0, server_default="0")
    steel_misses = Column(Integer, nullable=False, default=0, server_default="0")
    popper_hits = Column(Integer, nullable=False, default=0, server_default="0")
    popper_misses = Column(Integer, nullable=False, default=0, server_default="0")
    mini_popper_hits = Column(Integer, nullable=False, default=0, server_default="0")
    mini_popper_misses = Column(Integer, nullable=False, default=0, server_default="0")
    plate_hits = Column(Integer, nullable=False, default=0, server_default="0")
    plate_misses = Column(Integer, nullable=False, default=0, server_default="0")
    mini_plate_hits = Column(Integer, nullable=False, default=0, server_default="0")
    mini_plate_misses = Column(Integer, nullable=False, default=0, server_default="0")
    no_shoots = Column(Integer, nullable=False, default=0, server_default="0")
    procedurals = Column(Integer, nullable=False, default=0, server_default="0")
    ftsa = Column(Integer, nullable=False, default=0, server_default="0")
    extra_shots = Column(Integer, nullable=False, default=0, server_default="0")
    extra_hits = Column(Integer, nullable=False, default=0, server_default="0")
    custom_penalties_json = Column(Text, nullable=True)
    positive_points = Column(String, nullable=False, default="0", server_default="0")
    penalty_points = Column(String, nullable=False, default="0", server_default="0")
    final_points = Column(String, nullable=False, default="0", server_default="0")
    hit_factor = Column(String, nullable=False, default="0", server_default="0")
    stage_points = Column(String, nullable=False, default="0", server_default="0")
    stage_percent = Column(String, nullable=False, default="0", server_default="0")
    stage_place = Column(Integer, nullable=False, default=0, server_default="0")
    created_at = Column(String, nullable=True)
    updated_at = Column(String, nullable=True)


class Achievement(Base):
    __tablename__ = "achievements"
    __table_args__ = (
        UniqueConstraint(
            "competition_id",
            "participant_id",
            "category_id",
            name="uq_achievements_competition_participant_category",
        ),
        Index(
            "ix_achievements_user_timeline",
            "user_email",
            "awarded_at",
            "competition_id",
            "place",
        ),
    )

    id = Column(
        Integer,
        primary_key=True,
        index=True,
    )

    user_email = Column(
        String,
        index=True,
        nullable=False,
    )

    competition_id = Column(
        Integer,
        ForeignKey("competitions.id"),
        nullable=False,
    )

    participant_id = Column(
        Integer,
        ForeignKey("competition_participants.id"),
        nullable=False,
    )

    category_id = Column(
        String,
        nullable=False,
    )

    category_name = Column(
        String,
        nullable=False,
    )

    badge_type = Column(
        String,
        nullable=False,
    )

    medal = Column(
        String,
        nullable=False,
    )

    place = Column(
        Integer,
        nullable=False,
    )

    points = Column(
        String,
        nullable=False,
    )

    historical_path = Column(
        String,
        nullable=False,
    )

    awarded_at = Column(
        String,
        nullable=False,
    )


class RankingEntry(Base):
    __tablename__ = "ranking_entries"
    __table_args__ = (
        UniqueConstraint(
            "scope",
            "voivodeship",
            "metric",
            "user_id",
            name="uq_ranking_entries_scope_metric_user",
        ),
        Index(
            "ix_ranking_entries_lookup",
            "scope",
            "voivodeship",
            "metric",
            "place",
        ),
    )

    id = Column(
        Integer,
        primary_key=True,
        index=True,
    )

    scope = Column(
        String,
        nullable=False,
    )

    voivodeship = Column(
        String,
        nullable=False,
        default="",
        server_default="",
    )

    metric = Column(
        String,
        nullable=False,
    )

    metric_label = Column(
        String,
        nullable=False,
    )

    place = Column(
        Integer,
        nullable=False,
    )

    user_id = Column(
        Integer,
        ForeignKey("users.id"),
        nullable=False,
    )

    display_name = Column(
        String,
        nullable=False,
    )

    first_name = Column(
        String,
        nullable=True,
    )

    last_name = Column(
        String,
        nullable=True,
    )

    club = Column(
        String,
        nullable=True,
    )

    points = Column(
        String,
        nullable=False,
    )

    points_value = Column(
        String,
        nullable=False,
    )

    starts_count = Column(
        Integer,
        nullable=False,
        default=0,
        server_default="0",
    )

    updated_at = Column(
        String,
        nullable=False,
    )


class PzssCatalogClub(Base):
    __tablename__ = "pzss_catalog_clubs"

    id = Column(Integer, primary_key=True)
    short_name = Column(String, nullable=False)
    full_name = Column(String, nullable=False)
    license_number = Column(String, nullable=False)
    voivodeship = Column(String, nullable=False, default="")
    address = Column(String, nullable=False, default="")
    wzss = Column(String, nullable=False, default="")
    phone = Column(String, nullable=False, default="")
    email = Column(String, nullable=False, default="")
    website = Column(String, nullable=False, default="")
    active = Column(Boolean, nullable=False, default=True)
    is_permanent = Column(Boolean, nullable=False, default=False, server_default="false")
