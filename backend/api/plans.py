"""Single source of subscription prices and entitlement duration for hosted mode."""

from datetime import timedelta
from decimal import Decimal

from django.utils import timezone

from .models import Transaction

PLAN_DAYS = 30
PLAN_PRICES = {'pro': Decimal('200.00'), 'plus': Decimal('1000.00')}


def can_extend(profile, plan):
    return not profile.has_active_subscription or profile.subscription_type == plan


def activate(profile, plan, amount, *, from_balance=False):
    """Call within an atomic transaction while holding the profile lock."""
    if plan not in PLAN_PRICES or not can_extend(profile, plan):
        raise ValueError('Invalid plan transition')
    start = profile.subscription_expires_at if profile.has_active_subscription else timezone.now()
    profile.subscription_type = plan
    profile.subscription_expires_at = start + timedelta(days=PLAN_DAYS)
    fields = ['subscription_type', 'subscription_expires_at', 'updated_at']
    if from_balance:
        fields.append('balance')
    profile.save(update_fields=fields)
    return Transaction.objects.create(
        user_id=profile.user_id,
        transaction_type=f'subscription_{plan}',
        amount=amount,
        description=f'Покупка подписки {plan.upper()} на {PLAN_DAYS} дней',
    )


HOST_LIMITS = {'free': 2, 'pro': 5, 'plus': 20}


def active_plan(profile):
    if profile and profile.has_active_subscription and profile.subscription_type in PLAN_PRICES:
        return profile.subscription_type
    return 'free'
