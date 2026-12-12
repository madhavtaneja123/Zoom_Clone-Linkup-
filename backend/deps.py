from fastapi import Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.models import User

DEMO_USER_EMAIL = "alex.rivera@linkup.app"


def get_current_user(db: Session = Depends(get_db)) -> User:
    """Return the default demo user until authentication is added."""
    user = db.scalar(select(User).where(User.email == DEMO_USER_EMAIL))
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Demo user not found in database.",
        )
    return user
