# Memento

Цифровой подарок со сроком жизни: имя получателя, личное послание, цвет розы и
время. Подарок оживает как роза из частиц, увядает вместе с обратным отсчётом и
после завершения остаётся в архиве воспоминаний. Открывается по ссылке без
регистрации, отсчёт идёт на сервере и одинаков на всех устройствах.

3D-роза, типографика и общая эстетика исходного проекта сохранены; увядание и
цвет добавлены отдельными шейдерными параметрами. Красный — исходный цвет, при
нём роза выглядит ровно как раньше.

## Что внутри

```
backend/            FastAPI + SQLite, REST API, Dockerfile
  app/config.py     настройки из переменных окружения
  app/db.py         схема, WAL, триггер неизменяемости послания
  app/service.py    создание, серверный отсчёт, завершение, архив
  app/security.py   ключ владельца, rate limit, IP за прокси
  app/main.py       маршруты, CORS, лимит тела, security-заголовки
  tests/            pytest + httpx
web/                статический фронтенд (Cloudflare Pages)
  index.html        сохранённый дизайн + экраны продукта
  app.js            Three.js-сцена, параметры увядания и цвета
  shaders.js        вершина/фрагмент, увядание, обесцвечивание и оттенок
  rose.js atlas.js  геометрия и глифы (без изменений)
  ui.js             роутер, создание, подарок, архив
  palette.js        палитра роз и параметры оттенка
  api.js config.js  клиент API и адрес бэкенда
  serve.py          локальный сервер с SPA-fallback и прокси /api
docker-compose.yml  API + том данных + опциональный cloudflared
```

## Локальный запуск

Нужны Python 3.11+ и два терминала.

```bash
# 1. backend
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
DATABASE_PATH=./data/memento.db .venv/bin/uvicorn app.main:app \
  --host 127.0.0.1 --port 8000 --reload
```

```bash
# 2. frontend (из корня репозитория)
python3 web/serve.py
```

Откройте <http://127.0.0.1:4173>. Дев-сервер сам проксирует `/api/*` на
`127.0.0.1:8000`, поэтому CORS локально не мешает.

Для быстрой проверки выберите срок **1 минута** или **2 минуты** — они помечены
`тест`, но полностью проходят жизненный цикл: создание → увядание → завершение →
архив.

Документация API: <http://127.0.0.1:8000/api/docs>.

## API

Все ответы — JSON. Публичные ссылки не содержат ключей.

| Метод | Путь | Доступ | Назначение |
| --- | --- | --- | --- |
| `POST` | `/api/gifts` | `X-Owner-Key` | создать подарок |
| `GET` | `/api/gifts/{id}` | публично | состояние и послание подарка |
| `GET` | `/api/memories` | `X-Owner-Key` | активные и завершённые подарки устройства |
| `GET` | `/api/config` | публично | доступные сроки, цвета и лимиты |
| `GET` | `/api/health` | публично | проверка БД и версии |
| `GET` | `/api/admin/stats` | `X-Admin-Key` | счётчики (если задан ключ) |

Пример создания:

```bash
curl -X POST http://127.0.0.1:8000/api/gifts \
  -H 'Content-Type: application/json' \
  -H "X-Owner-Key: $(python3 -c 'import secrets; print(secrets.token_urlsafe(32))')" \
  -d '{"recipient":"Аня","sender":"Мира","message":"Спасибо за этот год.","durationSeconds":60,"color":"blue"}'
```

`sender` («от кого») необязателен: без него подарок выглядит как раньше, с ним под
посланием появляется подпись. Длина — как у имени получателя (по умолчанию 80).

`color` необязателен и по умолчанию равен `red`. Доступные ключи: `red`, `pink`,
`white`, `blue`, `purple`, `gold`; их же отдаёт `/api/config` вместе с подписями
и hex-цветами для визуального выбора. Неизвестный цвет отклоняется с `422`.

Ответ:

```json
{
  "gift": {
    "id": "6evQcNeK88pW",
    "recipient": "Аня",
    "sender": "Мира",
    "message": "Спасибо за этот год.",
    "durationSeconds": 60,
    "color": "blue",
    "createdAt": "2026-12-09T22:07:06.543Z",
    "expiresAt": "2026-12-09T22:08:06.543Z",
    "completedAt": null,
    "serverTime": "2026-12-09T22:07:06.543Z",
    "elapsedSeconds": 0,
    "remainingSeconds": 60,
    "progress": 0.0,
    "wilt": 0.0,
    "stage": "fresh",
    "status": "active",
    "seed": 616966608
  }
}
```

`stage`: `fresh` → `wilting` → `fading` → `completed`. Клиент считает увядание
из `createdAt`/`expiresAt`, сверяя часы по `serverTime`, поэтому переходы
одинаковы на всех устройствах.

## Как это работает

- **Серверный отсчёт.** Время жизни фиксируется в SQLite в момент создания.
  Фоновый sweeper каждые 15 секунд завершает истёкшие подарки, а чтение подарка
  делает это лениво, так что состояние не зависит от открытого браузера.
- **Увядание и цвет.** `progress` превращается в `wilt`; шейдер пригибает
  лепестки, гасит свечение, уменьшает частицы и уводит цвет в пыльный серый. При
  `wilt=0` роза выглядит ровно как раньше. Оттенок задаётся палитрой: шейдер
  переводит частицы в HSV и меняет тон, сохраняя глубину лепестков; красный
  рендерится без преобразования. Кнопка «смотреть розу» на экране подарка
  убирает текст и оставляет цветок с компактным серверным отсчётом внизу.
- **Неизменяемость.** Нет маршрута редактирования, а SQLite-триггер запрещает
  `UPDATE` полей `sender`, `recipient`, `message`, `color`, `duration_seconds`,
  `created_at`, `expires_at`. Меняется только `completed_at_ms`.
- **Архив без аккаунта.** Браузер генерирует 256-битный ключ владельца и хранит
  его в `localStorage`; сервер хранит только SHA-256. По этому ключу
  `/api/memories` отдаёт живые и завершённые подарки. Получателю ключ не нужен.
  Очистка данных сайта скрывает архив, но сами ссылки на подарки продолжают
  работать.
- **Защита.** Ограничения размера тела и частоты запросов, CORS-allowlist,
  security-заголовки, неподбираемые id, отсутствие регистрации и cookies.

## Docker Compose / UmbrelOS / Portainer

Соберите и запустите локально:

```bash
cp .env.example .env
# отредактируйте ALLOWED_ORIGINS под ваш домен Pages
docker compose up -d --build
curl http://127.0.0.1:8000/api/health
```

SQLite лежит в именованном томе `memento-data`. Контейнер работает не от root,
с `read_only`, без capabilities.

**Portainer на UmbrelOS:**

1. Stacks → **Add stack** → **Repository**.
2. Репозиторий `https://github.com/bemos-7/Memento`, ветка `dev`,
   compose path `docker-compose.yml`.
3. В **Environment variables** задайте значения из `.env.example`
   (как минимум `ALLOWED_ORIGINS`; при необходимости `ADMIN_API_KEY`).
4. Deploy the stack. Порт по умолчанию — `8000`.
5. Проверьте `http://<umbrel-ip>:8000/api/health`.

Portainer соберёт образ из `backend/` при первом деплое. Обновление — redeploy
стека после `git push`.

## Публичный API через Cloudflare Tunnel

**Вариант A: cloudflared в этом же compose-стеке.**

1. Zero Trust → Networks → Tunnels → Create tunnel → Docker. Скопируйте токен.
2. Public hostname: например `api.example.com`, service `http://api:8000`
   (имя сервиса внутри стека).
3. В Portainer добавьте переменные:
   `CLOUDFLARE_TUNNEL_TOKEN=<токен>` и `COMPOSE_PROFILES=tunnel`.
4. Redeploy. Проверьте `https://api.example.com/api/health`.

**Вариант B: cloudflared на хосте.** Пример конфига —
`deploy/cloudflared/config.yml.example`; service указывает на
`http://localhost:8000`. Запуск: `cloudflared tunnel run <name>`.

Не закрывайте публичный API через Cloudflare Access, если получатели должны
открывать подарки без входа. При желании Access можно повесить только на
`/api/admin/*`.

## Фронтенд на Cloudflare Pages

1. В `web/config.js` укажите адрес туннеля:
   ```js
   window.MEMENTO_CONFIG = { apiBase: "https://api.example.com" };
   ```
2. Закоммитьте изменение в ветку `dev` и запушьте.
3. Cloudflare Pages → Create project → подключите репозиторий.
   - Production branch: `main` (или `dev`), framework preset: **None**,
     build command: пусто, output directory: `web`.
   - Либо из корня: `npx wrangler pages deploy web --project-name memento`.
4. `_redirects` уже включает SPA-fallback для `/create`, `/memories`,
   `/gift/<id>`; `_headers` добавляет CSP и security-заголовки.
5. Добавьте origin Pages в `ALLOWED_ORIGINS` бэкенда, например:
   ```
   ALLOWED_ORIGINS=https://memento.pages.dev,https://memento.example
   ```
   Схема и хост должны совпадать точно, без завершающего слэша. После изменения
   переменных перезапустите API.
6. При желании привяжите custom domain в Pages и добавьте его в allowlist.

Ссылки на подарки строятся от `location.origin`, поэтому работают и на
`*.pages.dev`, и на собственном домене.

## Переменные окружения

| Переменная | По умолчанию | Смысл |
| --- | --- | --- |
| `DATABASE_PATH` | `./data/memento.db` | путь к SQLite |
| `ALLOWED_ORIGINS` | локальные `:4173` | CORS-allowlist через запятую |
| `ADMIN_API_KEY` | пусто | включает `/api/admin/stats` |
| `RATE_CREATE_PER_HOUR` | `12` | созданий с одного IP в час |
| `RATE_READ_PER_MINUTE` | `180` | чтений с одного IP в минуту |
| `COMPLETION_INTERVAL_SECONDS` | `15` | период sweeper'а |
| `MAX_MESSAGE_LENGTH` | `1200` | лимит послания |
| `MAX_RECIPIENT_LENGTH` | `80` | лимит имени |
| `MAX_REQUEST_BYTES` | `16384` | лимит тела запроса |
| `TRUST_PROXY` | `true` | читать `CF-Connecting-IP` / `X-Forwarded-For` |
| `CLOUDFLARE_TUNNEL_TOKEN` | — | только для профиля `tunnel` |

Доступные сроки заданы в `backend/app/config.py`: 1 и 2 минуты (тест), 1, 3,
6, 12 и 24 часа. Там же — палитра `ROSE_COLORS`. Фронтенд получает и сроки, и
цвета из `/api/config`.

## Тесты

```bash
cd backend
.venv/bin/python -m pytest -q
```

Покрыты создание, валидация, палитра цветов, серверное завершение, архив,
изоляция владельцев, неизменяемость на уровне БД, миграция старой базы,
rate limit, лимит тела и CORS.

## Ограничения

- Rate limit хранится в памяти процесса; запускайте один uvicorn worker
  (так и настроено в Dockerfile). Для нескольких реплик понадобится Redis.
- Архив привязан к браузеру. Это осознанный компромисс: нет аккаунтов, паролей
  и персональных данных, кроме имени и послания.
- Подарки не удаляются через API: завершённый подарок — это воспоминание.
  Для полного удаления данных остановите стек и удалите том `memento-data`.
