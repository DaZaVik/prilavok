"""initial_schema

Revision ID: 0001
Revises:
"""

from alembic import op
import sqlalchemy as sa


revision = '0001'
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(sa.schema.CreateSequence(sa.Sequence("order_numbers", start=1000)))
    op.create_table('users',
        sa.Column('email', sa.String(length=320), nullable=False),
        sa.Column('password_hash', sa.String(length=255), nullable=False),
        sa.Column('full_name', sa.String(length=200), nullable=False),
        sa.Column('is_active', sa.Boolean(), server_default=sa.text('true'), nullable=False),
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('email')
    )
    op.create_table('shops',
        sa.Column('owner_id', sa.Uuid(), nullable=False),
        sa.Column('name', sa.String(length=200), nullable=False),
        sa.Column('slug', sa.String(length=100), nullable=False),
        sa.Column('description', sa.Text(), nullable=True),
        sa.Column('pickup_address', sa.String(length=500), nullable=False),
        sa.Column('timezone', sa.String(length=100), nullable=False),
        sa.Column('is_active', sa.Boolean(), server_default=sa.text('true'), nullable=False),
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(['owner_id'], ['users.id'], ),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('slug')
    )
    op.create_index(op.f('ix_shops_owner_id'), 'shops', ['owner_id'], unique=False)
    op.create_table('orders',
        sa.Column('order_number', sa.String(length=32), nullable=False),
        sa.Column('shop_id', sa.Uuid(), nullable=False),
        sa.Column('customer_external_id', sa.String(length=255), nullable=False),
        sa.Column('customer_name', sa.String(length=200), nullable=True),
        sa.Column('source', sa.Enum('max', 'mcp', name='order_source', native_enum=False, create_constraint=True), nullable=False),
        sa.Column('status', sa.Enum('awaiting_payment', 'paid', 'accepted', 'ready', 'completed', 'cancelled', 'expired', name='order_status', native_enum=False, create_constraint=True), nullable=False),
        sa.Column('pickup_date', sa.Date(), nullable=False),
        sa.Column('total_amount', sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column('currency', sa.String(length=3), nullable=False),
        sa.Column('reservation_expires_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('idempotency_key', sa.String(length=255), nullable=False),
        sa.Column('request_hash', sa.String(length=64), nullable=False),
        sa.Column('paid_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('completed_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.CheckConstraint("total_amount > 0 AND currency = 'RUB'", name='ck_order_amount'),
        sa.ForeignKeyConstraint(['shop_id'], ['shops.id'], ),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('order_number'),
        sa.UniqueConstraint('shop_id', 'customer_external_id', 'idempotency_key', name='uq_order_checkout')
    )
    op.create_index('ix_order_shop_created_at', 'orders', ['shop_id', 'created_at'], unique=False)
    op.create_index('ix_order_shop_paid_at', 'orders', ['shop_id', 'paid_at'], unique=False)
    op.create_index('ix_order_shop_pickup_date', 'orders', ['shop_id', 'pickup_date'], unique=False)
    op.create_index('ix_order_status_expiry', 'orders', ['status', 'reservation_expires_at'], unique=False)
    op.create_table('payment_configs',
        sa.Column('shop_id', sa.Uuid(), nullable=False),
        sa.Column('encrypted_mcp_token', sa.Text(), nullable=False),
        sa.Column('is_connected', sa.Boolean(), server_default=sa.text('true'), nullable=False),
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(['shop_id'], ['shops.id'], ),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('shop_id')
    )
    op.create_table('products',
        sa.Column('shop_id', sa.Uuid(), nullable=False),
        sa.Column('sku', sa.String(length=255), nullable=False),
        sa.Column('name', sa.String(length=200), nullable=False),
        sa.Column('description', sa.Text(), server_default='', nullable=False),
        sa.Column('category', sa.String(length=200), nullable=True),
        sa.Column('price', sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column('currency', sa.String(length=3), server_default='RUB', nullable=False),
        sa.Column('people_count', sa.Integer(), nullable=True),
        sa.Column('default_daily_limit', sa.Integer(), nullable=False),
        sa.Column('image_url', sa.String(length=2048), nullable=True),
        sa.Column('is_active', sa.Boolean(), server_default=sa.text('true'), nullable=False),
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.CheckConstraint("price > 0 AND currency = 'RUB'", name='ck_product_price'),
        sa.CheckConstraint('default_daily_limit >= 0 AND (people_count IS NULL OR people_count > 0)', name='ck_product_limits'),
        sa.ForeignKeyConstraint(['shop_id'], ['shops.id'], ),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('shop_id', 'sku', name='uq_product_shop_sku')
    )
    op.create_table('daily_stock',
        sa.Column('product_id', sa.Uuid(), nullable=False),
        sa.Column('date', sa.Date(), nullable=False),
        sa.Column('daily_limit', sa.Integer(), nullable=False),
        sa.Column('reserved_quantity', sa.Integer(), server_default='0', nullable=False),
        sa.Column('sold_quantity', sa.Integer(), server_default='0', nullable=False),
        sa.Column('is_closed', sa.Boolean(), server_default=sa.text('false'), nullable=False),
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.CheckConstraint('daily_limit >= 0 AND reserved_quantity >= 0 AND sold_quantity >= 0 AND daily_limit >= reserved_quantity + sold_quantity', name='ck_daily_stock_quantities'),
        sa.ForeignKeyConstraint(['product_id'], ['products.id'], ),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('product_id', 'date', name='uq_daily_stock_product_date')
    )
    op.create_table('order_items',
        sa.Column('order_id', sa.Uuid(), nullable=False),
        sa.Column('product_id', sa.Uuid(), nullable=False),
        sa.Column('product_name', sa.String(length=200), nullable=False),
        sa.Column('quantity', sa.Integer(), nullable=False),
        sa.Column('unit_price', sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column('subtotal', sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.CheckConstraint('quantity > 0 AND unit_price > 0 AND subtotal = unit_price * quantity', name='ck_order_item_amount'),
        sa.ForeignKeyConstraint(['order_id'], ['orders.id'], ),
        sa.ForeignKeyConstraint(['product_id'], ['products.id'], ),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('order_id', 'product_id', name='uq_order_item_product')
    )
    op.create_index(op.f('ix_order_items_product_id'), 'order_items', ['product_id'], unique=False)
    op.create_table('payments',
        sa.Column('order_id', sa.Uuid(), nullable=False),
        sa.Column('external_payment_id', sa.String(length=255), nullable=True),
        sa.Column('idempotency_key', sa.String(length=64), nullable=False),
        sa.Column('status', sa.Enum('creating', 'pending', 'waiting_for_capture', 'succeeded', 'canceled', 'unknown', name='payment_status', native_enum=False, create_constraint=True), nullable=False),
        sa.Column('amount', sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column('currency', sa.String(length=3), nullable=False),
        sa.Column('confirmation_url', sa.Text(), nullable=True),
        sa.Column('paid_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.CheckConstraint("amount > 0 AND currency = 'RUB'", name='ck_payment_amount'),
        sa.CheckConstraint("status <> 'succeeded' OR (paid_at IS NOT NULL AND external_payment_id IS NOT NULL)", name='ck_payment_succeeded'),
        sa.ForeignKeyConstraint(['order_id'], ['orders.id'], ),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('external_payment_id'),
        sa.UniqueConstraint('idempotency_key'),
        sa.UniqueConstraint('order_id')
    )
    op.create_table('pickup_tokens',
        sa.Column('order_id', sa.Uuid(), nullable=False),
        sa.Column('code_hash', sa.String(length=64), nullable=False),
        sa.Column('encrypted_code', sa.Text(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('used_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.ForeignKeyConstraint(['order_id'], ['orders.id'], ),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('order_id')
    )


def downgrade() -> None:
    op.drop_table('pickup_tokens')
    op.drop_table('payments')
    op.drop_index(op.f('ix_order_items_product_id'), table_name='order_items')
    op.drop_table('order_items')
    op.drop_table('daily_stock')
    op.drop_table('products')
    op.drop_table('payment_configs')
    op.drop_index('ix_order_status_expiry', table_name='orders')
    op.drop_index('ix_order_shop_pickup_date', table_name='orders')
    op.drop_index('ix_order_shop_created_at', table_name='orders')
    op.drop_index('ix_order_shop_paid_at', table_name='orders')
    op.drop_table('orders')
    op.execute(sa.schema.DropSequence(sa.Sequence("order_numbers")))
    op.drop_index(op.f('ix_shops_owner_id'), table_name='shops')
    op.drop_table('shops')
    op.drop_table('users')
