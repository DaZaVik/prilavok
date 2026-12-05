"""Scope checkout retries to the identity namespace."""

from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_constraint("uq_order_checkout", "orders", type_="unique")
    op.create_unique_constraint(
        "uq_order_checkout", "orders", ["shop_id", "source", "customer_external_id", "idempotency_key"]
    )


def downgrade() -> None:
    op.drop_constraint("uq_order_checkout", "orders", type_="unique")
    op.create_unique_constraint(
        "uq_order_checkout", "orders", ["shop_id", "customer_external_id", "idempotency_key"]
    )
