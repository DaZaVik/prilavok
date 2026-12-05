# Контракты «Прилавка»

Префикс API — `/api/v1`. Схемы доступны в `/openapi.json`. UUID и даты передаются строками, деньги — десятичными строками с двумя знаками. Ошибки бизнес-логики возвращаются в `detail.code` и `detail.message`.

| Кто | Авторизация | Маршруты core |
| --- | --- | --- |
| Frontend | Bearer JWT после регистрации или входа | `/auth/me`, `/shops`, внутри магазина `/products`, `/inventory`, `/orders`, `/stats` |
| AI, MAX и внешний MCP | Публичное чтение | `/public/shops/{slug}`, `/public/shops/{slug}/products` |
| MAX и собственный MCP | `X-Internal-API-Key` | `POST /internal/shops/{shop_id}/orders`, `GET /internal/shops/{shop_id}/orders/{order_id}` |

При создании заказа передайте `source` (max или mcp), `customer_external_id` из проверенного контекста, `pickup_date`, `items` с product_id и quantity и стабильный `idempotency_key` на checkout. Ключ действует в рамках магазина, источника и покупателя. Повтор с эквивалентным списком позиций возвращает существующий заказ с HTTP 201. При изменении данных возвращается `409 IDEMPOTENCY_CONFLICT`.

Внутренний GET требует `X-Order-Source` (max или mcp) и `X-Customer-External-Id` в дополнение к сервисному ключу. Core сверяет магазин, источник и покупателя. Чужой и отсутствующий заказ возвращают `404 ORDER_NOT_FOUND`, отсутствие заголовков покупателя при валидном ключе — 422, недействительный или отсутствующий сервисный ключ — 401. MAX и MCP формируют оба заголовка из аутентифицированного контекста, а также проверяют привязку магазина к этому контексту. Общий ключ доверяет сервису, который передаёт эти данные.

После оплаты доверенные интеграции получают `pickup_code` через внутренний GET заказа. QR должен содержать это значение. Владелец переводит заказ в accepted, затем ready через PATCH статуса и завершает выдачу через `POST …/pickup` с полем code. Ссылка оплаты приходит из API модуля `payments`.

Ссылка MAX строится по `MAX_BOT_URL` с параметром start, адрес MCP по `MCP_BASE_URL/{slug}`.

## Python-контракт платежей

Модуль `payments` работает внутри общего FastAPI и использует общую PostgreSQL и `AsyncSession`. Он отвечает за MCP-клиент, создание платежа, идемпотентность вызовов ЮKassa, привязку внешнего ID, ссылку, сверку статуса, токены и платёжные ручки для клиентов. Общие ORM-модели `Payment`, `PaymentStatus` и `PaymentConfig` доступны в `app.modules.payments.models`. Схема поддерживает одну платёжную запись на заказ и уникальные внешний ID и ключ идемпотентности.

| Функция из `app.modules.orders.service` | Когда вызывать | Результат |
| --- | --- | --- |
| `get_order_for_payment(db, shop_id, order_id, *, lock=False)` | Прочитать заказ. Перед обновлением платежа передайте `lock=True` | `Order` с `total_amount: Decimal`, `currency`, статусом, позициями и сроком резерва |
| `lock_payable_order(db, shop_id, order_id)` | Перед регистрацией новой попытки | Заказ под блокировкой. Ошибка `INVALID_ORDER_STATUS`, если заказ уже закрыт или срок резерва истёк |
| `confirm_order_payment(db, shop_id, order_id, *, external_payment_id, amount, currency, cipher)` | После проверки `succeeded` у ЮKassa и сохранения внешнего ID | `(Order, pickup_code)`. В одной транзакции обновляет оплату и заказ, переводит резерв в проданное и выпускает код. Повтор возвращает прежний код до выдачи, после выдачи — `None` |
| `cancel_unpaid_order(db, shop_id, order_id)` | Для отказа от заказа без попытки оплаты или после сверки окончательной отмены | Заказ `cancelled` и освобождённый резерв. Повтор возвращает отменённый заказ. Активный либо неизвестный платёж приводит к `INVALID_ORDER_STATUS` |

Все три функции принимают сессию вызывающего кода и UUID магазина и заказа. Если заказ принадлежит другому магазину или отсутствует, они поднимают `DomainError(404, "ORDER_NOT_FOUND", ...)`.

- `get_order_for_payment` загружает позиции заказа. С `lock=True` получает блокировку строки заказа до завершения транзакции. Для новой попытки используйте `lock_payable_order`, который дополнительно проверяет статус и срок.
- `confirm_order_payment` принимает непустой внешний ID, конечный `Decimal`, валюту и экземпляр Fernet из `settings.cipher()`. Несовпадение ID либо отсутствие платёжной записи даёт `409 PAYMENT_ID_MISMATCH`, суммы — `400 PAYMENT_AMOUNT_MISMATCH`, валюты — `400 PAYMENT_CURRENCY_MISMATCH`. Неподходящий статус даёт `409 INVALID_ORDER_STATUS`. Валидное подтверждение существующей попытки принимается после истечения локального TTL, пока заказ ожидает оплаты и резерв удерживается. Повтор оставляет текущий статус заказа, в том числе `accepted`, `ready` и `completed`.
- `cancel_unpaid_order` принимает заказ в `awaiting_payment` без платёжной записи либо с окончательно отменённой попыткой. Для уже отменённого заказа возвращает его без повторного освобождения. Для истёкшего, оплаченного или ещё потенциально оплачиваемого заказа возвращает `409 INVALID_ORDER_STATUS`.

### Границы транзакций

1. В короткой транзакции заблокируйте заказ, проверьте наличие попытки и верните её при повторе. Для новой попытки проверьте заказ через `lock_payable_order`, создайте `Payment(status=CREATING)` со стабильным ключом идемпотентности и зафиксируйте транзакцию. Модуль должен блокировать **заказ перед изменением записи платежа**. Тот же порядок используют отмена, подтверждение и очистка резервов.
2. Выполните сетевой запрос вне транзакции. При таймауте сохраните попытку и сверяйте её у ЮKassa со стабильным ключом. Автоматическая очистка сохраняет резерв для `creating`, `pending`, `waiting_for_capture` и `unknown`.
3. После проверки ЮKassa откройте транзакцию. Под блокировкой заказа сохраните внешний ID, если ещё не привязан, и вызовите `confirm_order_payment`. Передавайте проверенные сумму как `Decimal` и валюту из ответа провайдера. Сервис сверит их с заказом и платёжной записью. После окончательной отмены установите `Payment.status = PaymentStatus.CANCELED` под той же блокировкой и вызовите `cancel_unpaid_order` в той же транзакции. Данные провайдера, ссылка и токены остаются в ведении модуля `payments`.

Пример вызова после проверки провайдера и привязки внешнего ID:

```python
from app.modules.orders.service import confirm_order_payment

async with session_factory.begin() as db:
    order, pickup_code = await confirm_order_payment(
        db, shop_id, order_id,
        external_payment_id=verified.id,
        amount=verified.amount,
        currency=verified.currency,
        cipher=settings.cipher(),
    )
# Данные заказа и код можно публиковать после успешного commit.
```

Сервисы принимают сессию вызывающего кода и не делают commit. При `DomainError` откатите транзакцию. Для повторной отправки кода backend использует ключ `PAYMENT_CONFIG_ENCRYPTION_KEY`, в том числе для кодов предыдущей версии.

Для каталога внутри приложения используйте `get_shop_by_slug` из `app.modules.shops.service`, `get_product` и `get_available_products` из `app.modules.catalog.service`, `create_order` и `get_order` из `app.modules.orders.service`.

Платёжные токены хранятся в зашифрованном виде. В журналах прокси и интеграций исключайте заголовки авторизации, идентификаторы покупателей, тела запросов и ответов с токенами или кодами выдачи. Параметры публичных ссылок MAX и MCP доступны покупателю.

## Маршруты владельца

Пути в колонке «Маршрут» указаны относительно `/api/v1`. При доступе к чужому магазину или ресурсу из другого магазина backend возвращает 404.

| Метод | Маршрут |
| --- | --- |
| POST | `/auth/register`, `/auth/login` |
| GET | `/auth/me` |
| GET, POST | `/shops` |
| GET, PATCH | `/shops/{shop_id}` |
| GET, POST | `/shops/{shop_id}/products` |
| POST | `/shops/{shop_id}/products/import` (multipart, поле `file`) |
| GET, PATCH, DELETE | `/shops/{shop_id}/products/{product_id}` |
| GET | `/shops/{shop_id}/inventory?date=YYYY-MM-DD` |
| PATCH | `/shops/{shop_id}/inventory/{product_id}` |
| GET | `/shops/{shop_id}/orders`, `/shops/{shop_id}/orders/{order_id}` |
| PATCH | `/shops/{shop_id}/orders/{order_id}/status` (accepted, ready или cancelled при безопасной отмене) |
| POST | `/shops/{shop_id}/orders/{order_id}/pickup` (код одноразовый) |
| GET | `/shops/{shop_id}/stats` |

`GET /health`, `GET /docs` и `GET /openapi.json` доступны без префикса.
