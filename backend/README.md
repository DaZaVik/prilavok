# Прилавок · Core Backend

FastAPI и PostgreSQL 16. Один backend ведёт каталог, остатки и заказы для всех магазинов. Frontend, MAX и собственный MCP используют общий API. ЮKassa подключается через модуль `payments` в том же приложении по [контракту команды](docs/contracts.md).

## Локальный запуск

Из корня репозитория:

```bash
cd backend
uv sync --locked
cp .env.example .env
docker compose -f compose.local.yml up -d --wait db
```

Заполните три пустых поля в `.env`. Следующая команда печатает значения для файла. Каждый запуск генерирует новые ключи.

```bash
uv run python - <<'PY'
from secrets import token_urlsafe
from cryptography.fernet import Fernet

for name in ("JWT_SECRET_KEY", "INTERNAL_API_KEY"):
    print(f"{name}={token_urlsafe(48)}")
print(f"PAYMENT_CONFIG_ENCRYPTION_KEY={Fernet.generate_key().decode()}")
PY

uv run alembic upgrade head
uv run uvicorn app.main:create_app --factory --reload
```

Swagger открыт по адресу `http://localhost:8000/docs`. Проверка готовности API и базы доступна по `GET /health`.

Чтобы запустить и API, и PostgreSQL в контейнерах, после заполнения `.env` выполните `docker compose -f compose.local.yml up -d --build --wait` из `backend/`. Если порт 5432 занят, задайте `LOCAL_POSTGRES_PORT=55440` перед командой. API внутри Compose подключается к сервису `db`, а Swagger доступен по тому же адресу.

## Демонстрационные данные

На локальной базе задайте `DEMO_OWNER_PASSWORD` длиной от 12 символов и выполните `uv run python -m scripts.seed`. Скрипт печатает email владельцев и slug магазинов. У магазинов разные каталоги. Заказы помечены демонстрационными идентификаторами покупателей и ожидают оплаты. Срок резервирования задаёт `RESERVATION_EXPIRE_MINUTES`.

## Интеграционные тесты

Тестам нужна отдельная база с именем, оканчивающимся на `_test`. Создайте её один раз и примените миграции:

```bash
docker compose -f compose.local.yml exec db createdb -U prilavok prilavok_test
export TEST_DATABASE_URL=postgresql+asyncpg://prilavok:prilavok@127.0.0.1:5432/prilavok_test
DATABASE_URL="$TEST_DATABASE_URL" uv run alembic upgrade head
DATABASE_URL="$TEST_DATABASE_URL" uv run alembic check
uv run pytest -q
```

## Docker и сервер

Соберите образ из корня репозитория:

```bash
docker build -t prilavok-backend:local backend
```

В общем Compose укажите `build: ./backend` и передайте переменные из серверного env-файла. В `DATABASE_URL` укажите имя сервиса PostgreSQL в сети Compose, отдельную роль и пароль. Контейнер применяет Alembic-миграции перед запуском Uvicorn, использует порт 8000 и включает healthcheck. Пропустите запуск приложения до готовности PostgreSQL через `depends_on` с `condition: service_healthy` или настройте повторный запуск контейнера.

На сервере выставьте `APP_ENV=production`, реальный origin в `FRONTEND_URL` и шаблоны ссылок, согласованные с командой, в `MAX_BOT_URL` и `MCP_BASE_URL`. Сохраните ключ шифрования между релизами. Он нужен для чтения токенов магазина и кодов выдачи, выпущенных предыдущей версией. Передавайте клиентский трафик через HTTPS-прокси. Ограничьте тело запроса прокси до 6 МиБ для каталога и настройте частоту запросов к регистрации и входу. Маршруты `/api/v1/internal/` предназначены для доверенных сервисов и должны быть доступны через внутреннюю сеть.

После запуска проверьте `GET /health` и пройдите заказ с тестовым аккаунтом ЮKassa. Приложение хранит резерв, пока по платежу есть неопределённость. Платёжный модуль сверяет такие операции с провайдером и сообщает backend окончательный статус.

## Основной сценарий API

1. Зарегистрировать владельца через `POST /api/v1/auth/register`, создать магазин через `POST /api/v1/shops`.
2. Загрузить CSV UTF-8 или XLSX как multipart-поле `file` в `POST /api/v1/shops/{shop_id}/products/import`. Обязательные колонки — `sku,name,price,daily_limit`. Для даты можно установить отдельный лимит или закрыть продажи через `PATCH …/inventory/{product_id}`.
3. Прочитать публичный каталог по slug, передать выбор в защищённый checkout. Backend проверяет товары, фиксирует цену и резервирует остаток в одной транзакции.
4. Платёжный модуль регистрирует платёж, связывает внешний идентификатор и подтверждает сумму после проверки ЮKassa. MAX или MCP получает код через внутренний GET заказа.
5. Владелец переводит заказ в `accepted`, затем `ready`. Предъявленный код завершает заказ через `POST …/pickup`. Повторная выдача возвращает конфликт.

Модели и операции разделены по предметным модулям в `app/modules`. Каждая запись заказа и изменения остатков используют общую транзакцию. Сервисы принимают асинхронную сессию. Граница вызова отвечает за commit или rollback.
