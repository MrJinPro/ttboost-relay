# 🚀 TTBoost Relay Server

WebSocket relay server для системы интерактивных оверлеев TTBoost.

## 📋 Что это?

Relay сервер маршрутизирует WebSocket сообщения между:
- **Desktop приложением** (источник событий подарков TikTok)
- **Web overlay** (отображение анимаций на стриме)

## 🏗️ Архитектура

```
Desktop App ─────┐
                 │
                 ├─► Relay Server ─────► Overlay #1
                 │   (session: abc123)
Desktop App ─────┘                  ├─► Overlay #2
(другой стример)                    └─► Overlay #3
```

### Изоляция по session ID

Каждый стример получает уникальный `session ID`. Relay сервер гарантирует, что:
- Сообщения стримера А не попадут стримеру Б
- Один desktop может отправлять на несколько overlay (для OBS + Live Studio одновременно)
- Автоматическая очистка неактивных сессий

## 🔧 Локальный запуск

### 1. Установка зависимостей

```bash
npm install
```

### 2. Запуск dev сервера

```bash
npm run dev
```

Сервер запустится на `http://localhost:3000`

### 3. Тестирование

Открой в браузере: `http://localhost:3000`

Тест WebSocket подключения:
```javascript
const ws = new WebSocket('ws://localhost:3000?session=test123&type=overlay');

ws.onopen = () => console.log('✅ Подключено');
ws.onmessage = (e) => console.log('📩 Сообщение:', JSON.parse(e.data));
ws.onerror = (e) => console.error('❌ Ошибка:', e);
```

## 🚀 Деплой на Railway

### 1. Создать проект в Railway

1. Открой [railway.app](https://railway.app)
2. Нажми **New Project**
3. Выбери **Deploy from GitHub repo** (или **Empty Project**)

### 2. Подключить репозиторий

Если через GitHub:
- Подключи GitHub аккаунт
- Выбери репозиторий TTBoost_pro
- Railway автоматически найдёт `relay-server/`

Если через CLI:
```bash
# Установить Railway CLI
npm i -g @railway/cli

# Войти в аккаунт
railway login

# Создать проект
railway init

# Деплой
railway up
```

### 3. Настроить переменные окружения

В Railway dashboard:
- Перейди в **Variables**
- Добавь (если нужно):
  - `NODE_ENV=production`
  - `PORT` (автоматически устанавливается Railway)

### 4. Настроить кастомный домен

В Railway:
1. Перейди в **Settings → Domains**
2. Нажми **Generate Domain** (получишь `*.railway.app`)
3. Или **Custom Domain** → введи `relay.ttboost.pro`

Затем в Cloudflare:
```
Type: CNAME
Name: relay
Target: ваш-проект.up.railway.app
Proxy: DNS only (серое облако)
TTL: Auto
```

### 5. Проверка деплоя

Открой:
- `https://relay.ttboost.pro` - главная страница со статистикой
- `https://relay.ttboost.pro/health` - health check endpoint

## 📡 API Endpoints

### HTTP Endpoints

- `GET /` - Главная страница с информацией и статистикой
- `GET /health` - Health check для мониторинга

### WebSocket

**Подключение:**
```
wss://relay.ttboost.pro?session=SESSION_ID&type=TYPE
```

**Параметры:**
- `session` (обязательно) - Уникальный ID сессии
- `type` (обязательно) - Тип клиента: `desktop` или `overlay`

**Примеры:**
```javascript
// Desktop приложение
const ws = new WebSocket('wss://relay.ttboost.pro?session=abc123&type=desktop');

// Overlay страница
const ws = new WebSocket('wss://relay.ttboost.pro?session=abc123&type=overlay');
```

## 📨 Формат сообщений

### Desktop → Overlay (событие подарка)

```json
{
  "type": "gift",
  "data": {
    "name": "розу",
    "donor": "username",
    "coins": 150,
    "combo": 5,
    "imageUrl": "https://...",
    "timestamp": 1730208000000
  }
}
```

### Desktop → Overlay (обновление статистики)

```json
{
  "type": "state",
  "data": {
    "topGift": { "name": "золотой спорткар", "value": 29999, "donor": "..." },
    "biggestCombo": { "count": 15, "gift": "розу", "donor": "..." },
    "totalCoins": 50000,
    "totalGifts": 120
  }
}
```

### Desktop → Overlay (сброс статистики)

```json
{
  "type": "reset",
  "data": null
}
```

### Server → Client (подтверждение подключения)

```json
{
  "type": "connected",
  "sessionId": "abc123",
  "clientType": "overlay",
  "timestamp": 1730208000000
}
```

## 🔐 Безопасность

- ✅ Изоляция по session ID (стримеры не видят чужие данные)
- ✅ Автоматическая очистка неактивных сессий
- ✅ Ping-pong для поддержания соединения
- ✅ Graceful shutdown при остановке сервера
- ⚠️ Нет аутентификации (session ID = ключ доступа)

**Примечание:** Session ID должен быть достаточно длинным и случайным (минимум 16 символов).

## 📊 Мониторинг

### Health Check

```bash
curl https://relay.ttboost.pro/health
```

Ответ:
```json
{
  "status": "ok",
  "sessions": 5,
  "timestamp": "2025-10-29T12:00:00.000Z"
}
```

### Логи

Сервер логирует все важные события:
- ✅ Новые подключения
- 📩 Входящие сообщения
- 📤 Пересылка сообщений
- 🔌 Отключения
- 🗑️ Очистка сессий

## 🐛 Troubleshooting

### WebSocket connection failed

**Проблема:** Overlay не может подключиться к relay серверу

**Решения:**
1. Проверь что relay server запущен: `https://relay.ttboost.pro/health`
2. Проверь DNS: `nslookup relay.ttboost.pro`
3. Проверь WebSocket URL в overlay коде
4. Открой DevTools → Network → WS для просмотра ошибок

### Сообщения не доходят до overlay

**Проблема:** Desktop отправляет, но overlay не получает

**Решения:**
1. Проверь что `session ID` одинаковый у desktop и overlay
2. Проверь логи relay сервера (Railway dashboard → Deploy → Logs)
3. Проверь что оба клиента подключены (проверь `type` параметр)

### Старые сессии не удаляются

**Проблема:** Много неактивных сессий в памяти

**Решения:**
1. Сессии автоматически удаляются через 5 минут после отключения
2. Дополнительная очистка каждый час
3. Проверь логи на наличие сообщений `🗑️ Сессия удалена`

## 📝 Changelog

### v1.0.0 (2025-10-29)
- ✅ Базовая функциональность relay сервера
- ✅ Маршрутизация по session ID
- ✅ Поддержка множественных overlay
- ✅ Автоочистка неактивных сессий
- ✅ Health check endpoint
- ✅ Graceful shutdown
- ✅ Railway deployment config

## 📄 License

MIT License - TTBoost Team
