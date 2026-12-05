from typing import Optional
from sqlalchemy import Integer, String, Boolean, Float, Text, ForeignKey, DateTime, func
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.db.session import Base
from app.db.schemas import CORE, PURIFIED_WATER

class AlertRule(Base):
    __tablename__ = "alert_rules"
    __table_args__ = {"schema": PURIFIED_WATER}

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    device_name: Mapped[str] = mapped_column(String(50), nullable=False)
    metric_name: Mapped[str] = mapped_column(String(50), nullable=False)
    threshold_min: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    threshold_max: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    sustained_seconds: Mapped[int] = mapped_column(Integer, default=300)
    severity: Mapped[str] = mapped_column(String(20), default="warning")
    notify_web: Mapped[bool] = mapped_column(Boolean, default=True)
    notify_line: Mapped[bool] = mapped_column(Boolean, default=False)
    notify_email: Mapped[bool] = mapped_column(Boolean, default=False)
    line_token: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    email_recipients: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    save_alarm: Mapped[bool] = mapped_column(Boolean, default=True, server_default="1")
    created_at: Mapped[DateTime] = mapped_column(DateTime, server_default=func.now())
    updated_at: Mapped[DateTime] = mapped_column(DateTime, server_default=func.now(), onupdate=func.now())

class AlertEvent(Base):
    __tablename__ = "alert_events"
    __table_args__ = {"schema": PURIFIED_WATER}

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    alert_rule_id: Mapped[int] = mapped_column(Integer, ForeignKey("purified_water.alert_rules.id"), nullable=False)
    device_name: Mapped[str] = mapped_column(String(50), nullable=False)
    metric_name: Mapped[str] = mapped_column(String(50), nullable=False)
    started_at: Mapped[DateTime] = mapped_column(DateTime(timezone=True), nullable=False)
    triggered_at: Mapped[Optional[DateTime]] = mapped_column(DateTime(timezone=True), nullable=True)
    ended_at: Mapped[Optional[DateTime]] = mapped_column(DateTime(timezone=True), nullable=True)
    trigger_value: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    duration_seconds: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    severity: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    acknowledged: Mapped[bool] = mapped_column(Boolean, default=False)
    acknowledged_by: Mapped[Optional[int]] = mapped_column(Integer, ForeignKey("core.users.id"), nullable=True)
    acknowledged_at: Mapped[Optional[DateTime]] = mapped_column(DateTime(timezone=True), nullable=True)
    # "แจ้งเตือนบนเว็บ" ของกฎ ณ ตอนเกิด: false = ไม่แสดงที่กระดิ่ง header / ผัง 3D (ยังบันทึก/ส่ง LINE-Email ตามปกติ)
    notify_web: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    created_at: Mapped[DateTime] = mapped_column(DateTime, server_default=func.now())

    alert_rule: Mapped["AlertRule"] = relationship()
    acknowledger: Mapped["User"] = relationship()

class NotificationSettings(Base):
    __tablename__ = "notification_settings"
    __table_args__ = {"schema": CORE}

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    notify_line: Mapped[bool] = mapped_column(Boolean, default=False)
    line_token: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    notify_email: Mapped[bool] = mapped_column(Boolean, default=False)
    email_recipients: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    updated_at: Mapped[DateTime] = mapped_column(DateTime, server_default=func.now(), onupdate=func.now())
