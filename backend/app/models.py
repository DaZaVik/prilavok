"""Load every model for migration metadata."""

from app.modules.auth.models import User
from app.modules.catalog.models import Product
from app.modules.inventory.models import DailyStock
from app.modules.orders.models import Order, OrderItem
from app.modules.payments.models import Payment, PaymentConfig
from app.modules.pickup.models import PickupToken
from app.modules.shops.models import Shop

__all__ = ["User", "Product", "DailyStock", "Order", "OrderItem", "Payment", "PaymentConfig", "PickupToken", "Shop"]
