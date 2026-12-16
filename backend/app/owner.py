"""The owner of this copy of the app: the super admin agent.

The owner enters a name and email in the first-time setup. They are used for the
built-in header banner, the default agent on listings and the default notification email.
"""
from sqlalchemy.orm import Session

from .models import Agent, PropertyConfig

PLACEHOLDER_NAMES = {"", "agent", "owner"}


def _real(name: str | None) -> str:
    n = (name or "").strip()
    return "" if n.lower() in PLACEHOLDER_NAMES else n


def get_owner(db: Session) -> Agent | None:
    return db.query(Agent).filter(Agent.is_super_admin.is_(True)).order_by(Agent.id).first()


def owner_name(db: Session) -> str:
    return _real(getattr(get_owner(db), "name", ""))


def owner_email(db: Session) -> str:
    return (getattr(get_owner(db), "email", "") or "").strip()


def setup_needed(db: Session) -> bool:
    return not owner_name(db)


def agent_name_for(db: Session, cfg: PropertyConfig) -> str:
    """Default agent name for a listing: its agent, else the owner, else "Agent"."""
    agent = db.get(Agent, cfg.agent_id) if cfg.agent_id else None
    return _real(getattr(agent, "name", "")) or owner_name(db) or "Agent"


def set_owner(db: Session, name: str, email: str) -> Agent:
    from .agent_service import ensure_super_agent

    agent = ensure_super_agent(db)
    agent.name = (name or "").strip() or agent.name
    agent.email = (email or "").strip()
    fill_notify_email(db)
    db.commit()
    db.refresh(agent)
    return agent


def fill_notify_email(db: Session) -> None:
    """Listings with no notification email get the owner's email. Does not commit."""
    email = owner_email(db)
    if not email:
        return
    for cfg in db.query(PropertyConfig).filter((PropertyConfig.notify_email.is_(None)) | (PropertyConfig.notify_email == "")):
        cfg.notify_email = email
