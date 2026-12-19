"""PUSULA veri modeli.

Tasarım ilkeleri:
- Öğrenci kimliği UUID'dir; öğrenci numarası tek başına güvenilir anahtar değildir.
- Sınav sonuçları, sınav anındaki merkez/sınıf/grup bilgisini kopya (snapshot) olarak saklar.
- PDF'den okunan ham değerler (raw_*) ve backend'in hesapladığı değerler (calc_*) ayrı tutulur.
- Ondalık değerler Numeric tipindedir; float kullanılmaz.
"""
import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    JSON,
    Boolean,
    Column,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Table,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base

J = JSON().with_variant(JSONB(), "postgresql")


def uid() -> str:
    return str(uuid.uuid4())


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


role_permissions = Table(
    "role_permissions",
    Base.metadata,
    Column("role_id", ForeignKey("roles.id", ondelete="CASCADE"), primary_key=True),
    Column("permission_id", ForeignKey("permissions.id", ondelete="CASCADE"), primary_key=True),
)


class Permission(Base):
    __tablename__ = "permissions"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(64), unique=True)
    name: Mapped[str] = mapped_column(String(200))


class Role(Base):
    __tablename__ = "roles"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(40), unique=True)
    name: Mapped[str] = mapped_column(String(100))
    # all: tüm veriler; center: atanmış merkezler; class: atanmış sınıflar; advisor: danışmanı olduğu öğrenciler
    scope: Mapped[str] = mapped_column(String(20), default="all")
    permissions: Mapped[list[Permission]] = relationship(secondary=role_permissions, lazy="selectin")


class User(TimestampMixin, Base):
    __tablename__ = "users"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    email: Mapped[str] = mapped_column(String(200), unique=True)
    full_name: Mapped[str] = mapped_column(String(200))
    password_hash: Mapped[str] = mapped_column(String(200))
    role_id: Mapped[int] = mapped_column(ForeignKey("roles.id"))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    session_version: Mapped[int] = mapped_column(Integer, default=1)
    failed_logins: Mapped[int] = mapped_column(Integer, default=0)
    locked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    role: Mapped[Role] = relationship(lazy="joined")
    assignments: Mapped[list["TeacherAssignment"]] = relationship(back_populates="user", lazy="selectin", cascade="all, delete-orphan")


class Center(TimestampMixin, Base):
    __tablename__ = "centers"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200), unique=True)
    short_name: Mapped[str | None] = mapped_column(String(60))
    address: Mapped[str | None] = mapped_column(Text)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class AcademicYear(Base):
    __tablename__ = "academic_years"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(20), unique=True)
    start_date: Mapped[date] = mapped_column(Date)
    end_date: Mapped[date] = mapped_column(Date)
    is_current: Mapped[bool] = mapped_column(Boolean, default=False)


class Group(Base):
    __tablename__ = "groups"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(100), unique=True)
    exam_family: Mapped[str] = mapped_column(String(10))  # LGS | YKS
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class SchoolClass(Base):
    __tablename__ = "classes"
    __table_args__ = (UniqueConstraint("center_id", "academic_year_id", "name"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    center_id: Mapped[int] = mapped_column(ForeignKey("centers.id"))
    academic_year_id: Mapped[int] = mapped_column(ForeignKey("academic_years.id"))
    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id"))
    name: Mapped[str] = mapped_column(String(60))
    field: Mapped[str | None] = mapped_column(String(30))  # Sayısal | Eşit Ağırlık | Sözel | Dil
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    center: Mapped[Center] = relationship(lazy="joined")
    group: Mapped[Group] = relationship(lazy="joined")


class Student(TimestampMixin, Base):
    __tablename__ = "students"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    first_name: Mapped[str] = mapped_column(String(100))
    last_name: Mapped[str] = mapped_column(String(100))
    full_name: Mapped[str] = mapped_column(String(200))
    normalized_name: Mapped[str] = mapped_column(String(200), index=True)
    search_text: Mapped[str] = mapped_column(Text, default="")
    student_no: Mapped[str | None] = mapped_column(String(30), index=True)
    student_no_verified: Mapped[bool] = mapped_column(Boolean, default=False)
    phone: Mapped[str | None] = mapped_column(String(30))
    parent_name: Mapped[str | None] = mapped_column(String(200))
    parent_phone: Mapped[str | None] = mapped_column(String(30))
    advisor_id: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    target_score: Mapped[Decimal | None] = mapped_column(Numeric(9, 4))
    target_net: Mapped[Decimal | None] = mapped_column(Numeric(7, 3))
    target_school: Mapped[str | None] = mapped_column(String(200))
    notes: Mapped[str | None] = mapped_column(Text)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    advisor: Mapped[User | None] = relationship(lazy="joined")
    enrollments: Mapped[list["StudentEnrollment"]] = relationship(back_populates="student", lazy="selectin", cascade="all, delete-orphan")
    aliases: Mapped[list["StudentAlias"]] = relationship(back_populates="student", lazy="selectin", cascade="all, delete-orphan")


class StudentAlias(Base):
    __tablename__ = "student_aliases"
    __table_args__ = (UniqueConstraint("student_id", "alias_normalized"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    student_id: Mapped[str] = mapped_column(ForeignKey("students.id", ondelete="CASCADE"))
    alias_raw: Mapped[str] = mapped_column(String(200))
    alias_normalized: Mapped[str] = mapped_column(String(200), index=True)
    source: Mapped[str] = mapped_column(String(20), default="import")
    confirmed_by: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    student: Mapped[Student] = relationship(back_populates="aliases")


class StudentEnrollment(Base):
    __tablename__ = "student_enrollments"
    __table_args__ = (UniqueConstraint("student_id", "academic_year_id", "center_id", "group_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    student_id: Mapped[str] = mapped_column(ForeignKey("students.id", ondelete="CASCADE"))
    academic_year_id: Mapped[int] = mapped_column(ForeignKey("academic_years.id"))
    center_id: Mapped[int] = mapped_column(ForeignKey("centers.id"))
    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id"))
    class_id: Mapped[int | None] = mapped_column(ForeignKey("classes.id", ondelete="SET NULL"))
    field: Mapped[str | None] = mapped_column(String(30))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    start_date: Mapped[date | None] = mapped_column(Date)
    end_date: Mapped[date | None] = mapped_column(Date)
    student: Mapped[Student] = relationship(back_populates="enrollments")
    center: Mapped[Center] = relationship(lazy="joined")
    group: Mapped[Group] = relationship(lazy="joined")
    school_class: Mapped[SchoolClass | None] = relationship(lazy="joined")
    academic_year: Mapped[AcademicYear] = relationship(lazy="joined")


class ExamType(Base):
    __tablename__ = "exam_types"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(20), unique=True)
    name: Mapped[str] = mapped_column(String(100))
    family: Mapped[str] = mapped_column(String(10))  # LGS | YKS
    # Kaç yanlışın bir doğruyu götürdüğü. 0 = yanlış cezası yok. Sınav bazında değiştirilebilir.
    wrong_divisor: Mapped[int] = mapped_column(Integer, default=3)
    subjects: Mapped[list["Subject"]] = relationship(back_populates="exam_type", lazy="selectin", order_by="Subject.display_order")


class Subject(Base):
    __tablename__ = "subjects"
    __table_args__ = (UniqueConstraint("exam_type_id", "code"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    exam_type_id: Mapped[int] = mapped_column(ForeignKey("exam_types.id"))
    code: Mapped[str] = mapped_column(String(40))
    name: Mapped[str] = mapped_column(String(100))
    default_question_count: Mapped[int] = mapped_column(Integer)
    display_order: Mapped[int] = mapped_column(Integer, default=0)
    exam_type: Mapped[ExamType] = relationship(back_populates="subjects")


class Publisher(Base):
    __tablename__ = "publishers"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200), unique=True)


class Exam(TimestampMixin, Base):
    __tablename__ = "exams"
    __table_args__ = (Index("ix_exams_date_type", "exam_date", "exam_type_id"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    name: Mapped[str] = mapped_column(String(200))
    exam_type_id: Mapped[int] = mapped_column(ForeignKey("exam_types.id"))
    publisher_id: Mapped[int | None] = mapped_column(ForeignKey("publishers.id"))
    academic_year_id: Mapped[int] = mapped_column(ForeignKey("academic_years.id"))
    center_id: Mapped[int] = mapped_column(ForeignKey("centers.id"))
    group_id: Mapped[int | None] = mapped_column(ForeignKey("groups.id"))
    class_id: Mapped[int | None] = mapped_column(ForeignKey("classes.id", ondelete="SET NULL"))
    grade_label: Mapped[str | None] = mapped_column(String(40))
    exam_date: Mapped[date] = mapped_column(Date)
    description: Mapped[str | None] = mapped_column(Text)
    wrong_divisor: Mapped[int] = mapped_column(Integer, default=3)
    clamp_negative_subject_net: Mapped[bool] = mapped_column(Boolean, default=False)
    has_expected_list: Mapped[bool] = mapped_column(Boolean, default=False)
    created_by: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    exam_type: Mapped[ExamType] = relationship(lazy="joined")
    publisher: Mapped[Publisher | None] = relationship(lazy="joined")
    center: Mapped[Center] = relationship(lazy="joined")
    group: Mapped[Group | None] = relationship(lazy="joined")
    academic_year: Mapped[AcademicYear] = relationship(lazy="joined")
    subjects: Mapped[list["ExamSubject"]] = relationship(lazy="selectin", order_by="ExamSubject.display_order", cascade="all, delete-orphan")


class ExamSubject(Base):
    __tablename__ = "exam_subjects"
    __table_args__ = (UniqueConstraint("exam_id", "subject_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    exam_id: Mapped[str] = mapped_column(ForeignKey("exams.id", ondelete="CASCADE"))
    subject_id: Mapped[int] = mapped_column(ForeignKey("subjects.id"))
    question_count: Mapped[int] = mapped_column(Integer)
    display_order: Mapped[int] = mapped_column(Integer, default=0)
    subject: Mapped[Subject] = relationship(lazy="joined")


class ExamParticipant(Base):
    """Sınava katılması beklenen öğrenciler. Yalnızca beklenen liste oluşturulmuşsa 'absent' kaydı olur."""

    __tablename__ = "exam_participants"
    __table_args__ = (UniqueConstraint("exam_id", "student_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    exam_id: Mapped[str] = mapped_column(ForeignKey("exams.id", ondelete="CASCADE"))
    student_id: Mapped[str] = mapped_column(ForeignKey("students.id", ondelete="CASCADE"))
    status: Mapped[str] = mapped_column(String(20), default="attended")  # attended | absent | excused


class ExamResult(Base):
    __tablename__ = "exam_results"
    __table_args__ = (UniqueConstraint("exam_id", "student_id", name="uq_result_exam_student"), Index("ix_results_student", "student_id"))
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    exam_id: Mapped[str] = mapped_column(ForeignKey("exams.id", ondelete="CASCADE"))
    student_id: Mapped[str] = mapped_column(ForeignKey("students.id", ondelete="CASCADE"))
    raw_name: Mapped[str] = mapped_column(String(200))
    raw_student_no: Mapped[str | None] = mapped_column(String(30))
    raw_group_label: Mapped[str | None] = mapped_column(String(100))
    raw_total_net: Mapped[Decimal | None] = mapped_column(Numeric(7, 3))
    raw_score: Mapped[Decimal | None] = mapped_column(Numeric(10, 4))
    calc_total_net: Mapped[Decimal | None] = mapped_column(Numeric(7, 3))
    # Sınav anındaki kayıt bilgisi (sonradan sınıf değişse de korunur)
    center_id: Mapped[int | None] = mapped_column(ForeignKey("centers.id"))
    group_id: Mapped[int | None] = mapped_column(ForeignKey("groups.id"))
    class_id: Mapped[int | None] = mapped_column(ForeignKey("classes.id", ondelete="SET NULL"))
    field: Mapped[str | None] = mapped_column(String(30))
    source_page: Mapped[int | None] = mapped_column(Integer)
    source_line: Mapped[int | None] = mapped_column(Integer)
    import_row_id: Mapped[str | None] = mapped_column(ForeignKey("import_rows.id", ondelete="SET NULL"))
    validation: Mapped[dict | None] = mapped_column(J)
    subjects: Mapped[list["SubjectResult"]] = relationship(lazy="selectin", cascade="all, delete-orphan")
    exam: Mapped[Exam] = relationship(lazy="joined")


class SubjectResult(Base):
    __tablename__ = "subject_results"
    __table_args__ = (UniqueConstraint("exam_result_id", "subject_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    exam_result_id: Mapped[str] = mapped_column(ForeignKey("exam_results.id", ondelete="CASCADE"))
    subject_id: Mapped[int] = mapped_column(ForeignKey("subjects.id"))
    question_count: Mapped[int] = mapped_column(Integer)
    correct: Mapped[int | None] = mapped_column(Integer)
    wrong: Mapped[int | None] = mapped_column(Integer)
    blank: Mapped[int | None] = mapped_column(Integer)  # hesaplanan: soru - doğru - yanlış
    raw_net: Mapped[Decimal | None] = mapped_column(Numeric(7, 3))
    calc_net: Mapped[Decimal | None] = mapped_column(Numeric(7, 3))
    raw_percent: Mapped[Decimal | None] = mapped_column(Numeric(6, 2))
    calc_percent: Mapped[Decimal | None] = mapped_column(Numeric(6, 2))
    subject: Mapped[Subject] = relationship(lazy="joined")


class ImportBatch(Base):
    __tablename__ = "import_batches"
    __table_args__ = (
        Index("uq_import_hash_active", "file_hash", unique=True, postgresql_where=text("status <> 'rolled_back' AND status <> 'discarded'")),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    file_name: Mapped[str] = mapped_column(String(300))
    file_hash: Mapped[str] = mapped_column(String(64), index=True)
    file_size: Mapped[int] = mapped_column(Integer)
    page_count: Mapped[int] = mapped_column(Integer, default=0)
    parser_name: Mapped[str | None] = mapped_column(String(60))
    status: Mapped[str] = mapped_column(String(20), default="parsed")  # parsed | needs_mapping | committed | rolled_back | discarded | failed
    storage_path: Mapped[str | None] = mapped_column(String(500))
    exam_meta: Mapped[dict] = mapped_column(J, default=dict)
    parse_report: Mapped[dict] = mapped_column(J, default=dict)
    summary: Mapped[dict] = mapped_column(J, default=dict)
    exam_id: Mapped[str | None] = mapped_column(ForeignKey("exams.id", ondelete="SET NULL"))
    created_by: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    committed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    rolled_back_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    rows: Mapped[list["ImportRow"]] = relationship(cascade="all, delete-orphan", order_by="ImportRow.row_index")


class ImportRow(Base):
    __tablename__ = "import_rows"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    batch_id: Mapped[str] = mapped_column(ForeignKey("import_batches.id", ondelete="CASCADE"), index=True)
    row_index: Mapped[int] = mapped_column(Integer)
    page: Mapped[int] = mapped_column(Integer)
    line_no: Mapped[int] = mapped_column(Integer)
    bbox: Mapped[list | None] = mapped_column(J)
    raw_text: Mapped[str] = mapped_column(Text)
    parsed: Mapped[dict] = mapped_column(J)  # parser çıktısı (değiştirilmez)
    data: Mapped[dict] = mapped_column(J)  # kullanıcı düzeltmeleriyle güncel değer
    issues: Mapped[list] = mapped_column(J, default=list)
    match_status: Mapped[str] = mapped_column(String(20), default="new")  # matched | new | suspect | duplicate | error
    candidates: Mapped[list] = mapped_column(J, default=list)
    decision: Mapped[str] = mapped_column(String(20), default="pending")  # match | new | later | skip | pending
    student_id: Mapped[str | None] = mapped_column(ForeignKey("students.id", ondelete="SET NULL"))
    edited: Mapped[bool] = mapped_column(Boolean, default=False)


class MatchingReview(Base):
    __tablename__ = "matching_reviews"
    id: Mapped[int] = mapped_column(primary_key=True)
    import_row_id: Mapped[str | None] = mapped_column(ForeignKey("import_rows.id", ondelete="SET NULL"))
    student_id: Mapped[str | None] = mapped_column(ForeignKey("students.id", ondelete="SET NULL"))
    raw_name: Mapped[str] = mapped_column(String(200))
    decision: Mapped[str] = mapped_column(String(20))
    score: Mapped[Decimal | None] = mapped_column(Numeric(5, 2))
    method: Mapped[str | None] = mapped_column(String(40))
    reviewed_by: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class TeacherAssignment(Base):
    __tablename__ = "teacher_assignments"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    center_id: Mapped[int | None] = mapped_column(ForeignKey("centers.id", ondelete="CASCADE"))
    class_id: Mapped[int | None] = mapped_column(ForeignKey("classes.id", ondelete="CASCADE"))
    subject_code: Mapped[str | None] = mapped_column(String(40))
    user: Mapped[User] = relationship(back_populates="assignments")


class StudentGoal(TimestampMixin, Base):
    __tablename__ = "student_goals"
    id: Mapped[int] = mapped_column(primary_key=True)
    student_id: Mapped[str] = mapped_column(ForeignKey("students.id", ondelete="CASCADE"), index=True)
    exam_type_id: Mapped[int] = mapped_column(ForeignKey("exam_types.id"))
    subject_id: Mapped[int | None] = mapped_column(ForeignKey("subjects.id"))
    target_net: Mapped[Decimal | None] = mapped_column(Numeric(7, 3))
    target_score: Mapped[Decimal | None] = mapped_column(Numeric(10, 4))
    target_date: Mapped[date | None] = mapped_column(Date)
    description: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(20), default="active")
    created_by: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


class GuidanceNote(TimestampMixin, Base):
    __tablename__ = "guidance_notes"
    id: Mapped[int] = mapped_column(primary_key=True)
    student_id: Mapped[str] = mapped_column(ForeignKey("students.id", ondelete="CASCADE"), index=True)
    author_id: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    category: Mapped[str] = mapped_column(String(40), default="genel")
    note: Mapped[str] = mapped_column(Text)
    author: Mapped[User | None] = relationship(lazy="joined")


class MeetingPeriod(Base):
    __tablename__ = "meeting_periods"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    start_date: Mapped[date] = mapped_column(Date)
    end_date: Mapped[date] = mapped_column(Date)
    academic_year_id: Mapped[int | None] = mapped_column(ForeignKey("academic_years.id"))
    center_id: Mapped[int | None] = mapped_column(ForeignKey("centers.id"))
    group_id: Mapped[int | None] = mapped_column(ForeignKey("groups.id"))
    description: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ParentMeeting(TimestampMixin, Base):
    __tablename__ = "parent_meetings"
    id: Mapped[int] = mapped_column(primary_key=True)
    student_id: Mapped[str] = mapped_column(ForeignKey("students.id", ondelete="CASCADE"), index=True)
    period_id: Mapped[int | None] = mapped_column(ForeignKey("meeting_periods.id", ondelete="SET NULL"))
    teacher_id: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    meeting_date: Mapped[date] = mapped_column(Date)
    audience: Mapped[str] = mapped_column(String(20), default="veli")  # veli | ogrenci
    channel: Mapped[str] = mapped_column(String(20), default="telefon")  # telefon | yuz_yuze | cevrimici
    status: Mapped[str] = mapped_column(String(30), default="planlandi")
    note: Mapped[str | None] = mapped_column(Text)
    goals: Mapped[str | None] = mapped_column(Text)
    decisions: Mapped[str | None] = mapped_column(Text)
    follow_up_date: Mapped[date | None] = mapped_column(Date)
    academic_snapshot: Mapped[dict | None] = mapped_column(J)
    teacher: Mapped[User | None] = relationship(lazy="joined")


class Alert(Base):
    __tablename__ = "alerts"
    id: Mapped[int] = mapped_column(primary_key=True)
    student_id: Mapped[str] = mapped_column(ForeignKey("students.id", ondelete="CASCADE"), index=True)
    exam_type_id: Mapped[int | None] = mapped_column(ForeignKey("exam_types.id"))
    rule_code: Mapped[str] = mapped_column(String(40))
    level: Mapped[str] = mapped_column(String(10))  # red | orange | yellow | green
    title: Mapped[str] = mapped_column(String(200))
    reason: Mapped[str] = mapped_column(Text)
    data: Mapped[dict] = mapped_column(J, default=dict)
    suggested_action: Mapped[str | None] = mapped_column(Text)
    responsible_id: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    exam_id: Mapped[str | None] = mapped_column(ForeignKey("exams.id", ondelete="CASCADE"))
    fingerprint: Mapped[str] = mapped_column(String(200), unique=True)
    reviewed: Mapped[bool] = mapped_column(Boolean, default=False)
    reviewed_by: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    review_note: Mapped[str | None] = mapped_column(Text)
    follow_up_date: Mapped[date | None] = mapped_column(Date)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class AIAnalysis(Base):
    __tablename__ = "ai_analyses"
    id: Mapped[int] = mapped_column(primary_key=True)
    scope: Mapped[str] = mapped_column(String(20))  # student | class | center | exam
    scope_ref: Mapped[str] = mapped_column(String(64), index=True)
    kind: Mapped[str] = mapped_column(String(40))
    provider: Mapped[str] = mapped_column(String(20))  # anthropic | openai | rules
    model: Mapped[str | None] = mapped_column(String(80))
    input_hash: Mapped[str] = mapped_column(String(64), index=True)
    input_payload: Mapped[dict] = mapped_column(J)
    output: Mapped[dict] = mapped_column(J)
    edited_output: Mapped[dict | None] = mapped_column(J)
    status: Mapped[str] = mapped_column(String(20), default="draft")  # draft | approved
    latest_exam_id: Mapped[str | None] = mapped_column(String(36))
    tokens_in: Mapped[int] = mapped_column(Integer, default=0)
    tokens_out: Mapped[int] = mapped_column(Integer, default=0)
    created_by: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    approved_by: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Report(Base):
    __tablename__ = "reports"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    kind: Mapped[str] = mapped_column(String(40))
    title: Mapped[str] = mapped_column(String(300))
    params: Mapped[dict] = mapped_column(J, default=dict)
    file_path: Mapped[str] = mapped_column(String(500))
    created_by: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class AuditLog(Base):
    __tablename__ = "audit_logs"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    action: Mapped[str] = mapped_column(String(60))
    entity: Mapped[str] = mapped_column(String(60))
    entity_id: Mapped[str | None] = mapped_column(String(64))
    before: Mapped[dict | None] = mapped_column(J)
    after: Mapped[dict | None] = mapped_column(J)
    ip: Mapped[str | None] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), index=True)


class Setting(Base):
    __tablename__ = "settings"
    key: Mapped[str] = mapped_column(String(80), primary_key=True)
    value: Mapped[dict] = mapped_column(J)
    updated_by: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


# --- Kazanım / soru bazlı analiz altyapısı (ileride soru bazlı PDF formatları için) ---
class LearningOutcome(Base):
    __tablename__ = "learning_outcomes"
    __table_args__ = (UniqueConstraint("subject_id", "code"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    subject_id: Mapped[int] = mapped_column(ForeignKey("subjects.id"))
    code: Mapped[str] = mapped_column(String(40))
    description: Mapped[str] = mapped_column(Text)


class ExamQuestion(Base):
    __tablename__ = "exam_questions"
    __table_args__ = (UniqueConstraint("exam_subject_id", "question_no"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    exam_subject_id: Mapped[int] = mapped_column(ForeignKey("exam_subjects.id", ondelete="CASCADE"))
    question_no: Mapped[int] = mapped_column(Integer)
    answer_key: Mapped[str | None] = mapped_column(String(5))
    outcome_id: Mapped[int | None] = mapped_column(ForeignKey("learning_outcomes.id", ondelete="SET NULL"))


class QuestionResponse(Base):
    __tablename__ = "question_responses"
    __table_args__ = (UniqueConstraint("exam_result_id", "exam_question_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    exam_result_id: Mapped[str] = mapped_column(ForeignKey("exam_results.id", ondelete="CASCADE"))
    exam_question_id: Mapped[int] = mapped_column(ForeignKey("exam_questions.id", ondelete="CASCADE"))
    answer: Mapped[str | None] = mapped_column(String(5))
    is_correct: Mapped[bool | None] = mapped_column(Boolean)
