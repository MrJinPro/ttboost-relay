import express from 'express';
import { WebSocketServer } from 'ws';
import http from 'http';

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

// Хранилище активных подключений по session ID
const sessions = new Map();

// Health check endpoint для Railway
app.get('/health', (req, res) => {
  res.json({ 
    status: 'ok', 
    sessions: sessions.size,
    timestamp: new Date().toISOString()
  });
});

// Главная страница с информацией
app.get('/', (req, res) => {
  res.send(`
    <html>
      <head>
        <title>TTBoost Relay Server</title>
        <style>
          body { 
            font-family: system-ui; 
            max-width: 800px; 
            margin: 50px auto; 
            padding: 20px;
            background: #0f172a;
            color: #e2e8f0;
          }
          h1 { color: #818cf8; }
          .stats { 
            background: #1e293b; 
            padding: 20px; 
            border-radius: 8px;
            margin: 20px 0;
          }
          .stat-item { 
            display: flex; 
            justify-content: space-between; 
            padding: 8px 0;
            border-bottom: 1px solid #334155;
          }
          .stat-item:last-child { border-bottom: none; }
          .value { color: #34d399; font-weight: bold; }
          code { 
            background: #334155; 
            padding: 2px 8px; 
            border-radius: 4px;
            color: #fbbf24;
          }
        </style>
      </head>
      <body>
        <h1>🚀 TTBoost Relay Server</h1>
        <p>WebSocket relay server для системы интерактивных оверлеев TTBoost</p>
        
        <div class="stats">
          <h2>📊 Статус</h2>
          <div class="stat-item">
            <span>Активных сессий:</span>
            <span class="value">${sessions.size}</span>
          </div>
          <div class="stat-item">
            <span>WebSocket подключений:</span>
            <span class="value">${wss.clients.size}</span>
          </div>
          <div class="stat-item">
            <span>Время работы:</span>
            <span class="value">${process.uptime().toFixed(0)}s</span>
          </div>
        </div>

        <h2>🔌 Использование</h2>
        <p><strong>Desktop приложение:</strong></p>
        <code>wss://relay.ttboost.pro?session=SESSION_ID&type=desktop</code>
        
        <p><strong>Overlay страница:</strong></p>
        <code>wss://relay.ttboost.pro?session=SESSION_ID&type=overlay</code>

        <p style="margin-top: 40px; color: #64748b; font-size: 14px;">
          Made with ❤️ by TTBoost Team
        </p>
      </body>
    </html>
  `);
});

// WebSocket соединение
wss.on('connection', (ws, req) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const sessionId = url.searchParams.get('session');
  const clientType = url.searchParams.get('type'); // 'desktop' или 'overlay'

  if (!sessionId) {
    console.log('❌ Подключение отклонено: нет session ID');
    ws.close(1008, 'Missing session parameter');
    return;
  }

  console.log(`✅ Новое подключение: session=${sessionId}, type=${clientType}`);

  // Создаём или получаем сессию
  if (!sessions.has(sessionId)) {
    sessions.set(sessionId, {
      desktop: null,
      overlays: new Set(),
      createdAt: Date.now()
    });
  }

  const session = sessions.get(sessionId);

  // Сохраняем клиента в сессии
  if (clientType === 'desktop') {
    // Если уже есть desktop подключение, закрываем старое
    if (session.desktop) {
      console.log(`⚠️ Закрываем старое desktop подключение для session=${sessionId}`);
      session.desktop.close(1000, 'New desktop connection');
    }
    session.desktop = ws;
    console.log(`🖥️ Desktop подключён к session=${sessionId}`);
  } else if (clientType === 'overlay') {
    session.overlays.add(ws);
    console.log(`🎨 Overlay подключён к session=${sessionId} (всего оверлеев: ${session.overlays.size})`);
  }

  // Сообщаем клиенту о успешном подключении
  ws.send(JSON.stringify({
    type: 'connected',
    sessionId: sessionId,
    clientType: clientType,
    timestamp: Date.now()
  }));

  // Обработка сообщений
  ws.on('message', (data) => {
    try {
      const message = JSON.parse(data.toString());
      console.log(`📩 Сообщение от ${clientType} (session=${sessionId}):`, message.type);

      // Desktop отправляет данные → пересылаем всем overlay в этой сессии
      if (clientType === 'desktop') {
        const overlayCount = session.overlays.size;
        console.log(`📤 Пересылка ${overlayCount} overlay(s)...`);
        
        session.overlays.forEach(overlay => {
          if (overlay.readyState === overlay.OPEN) {
            overlay.send(JSON.stringify(message));
          }
        });

        console.log(`✅ Отправлено ${overlayCount} overlay(s)`);
      }

      // Overlay может отправлять обратную связь Desktop (опционально)
      if (clientType === 'overlay' && session.desktop) {
        if (session.desktop.readyState === session.desktop.OPEN) {
          session.desktop.send(JSON.stringify({
            type: 'overlay-feedback',
            data: message
          }));
        }
      }

    } catch (error) {
      console.error('❌ Ошибка парсинга сообщения:', error);
    }
  });

  // Обработка отключения
  ws.on('close', () => {
    console.log(`🔌 Отключение: session=${sessionId}, type=${clientType}`);

    if (clientType === 'desktop') {
      session.desktop = null;
      console.log(`🖥️ Desktop отключён от session=${sessionId}`);
    } else if (clientType === 'overlay') {
      session.overlays.delete(ws);
      console.log(`🎨 Overlay отключён от session=${sessionId} (осталось: ${session.overlays.size})`);
    }

    // Если сессия пустая, удаляем её через 5 минут
    if (!session.desktop && session.overlays.size === 0) {
      setTimeout(() => {
        if (!session.desktop && session.overlays.size === 0) {
          sessions.delete(sessionId);
          console.log(`🗑️ Сессия ${sessionId} удалена (неактивна)`);
        }
      }, 5 * 60 * 1000); // 5 минут
    }
  });

  // Обработка ошибок
  ws.on('error', (error) => {
    console.error(`❌ WebSocket ошибка (session=${sessionId}):`, error.message);
  });

  // Ping-pong для поддержания соединения
  const pingInterval = setInterval(() => {
    if (ws.readyState === ws.OPEN) {
      ws.ping();
    } else {
      clearInterval(pingInterval);
    }
  }, 30000); // каждые 30 секунд

  ws.on('pong', () => {
    // Клиент жив
  });
});

// Периодическая очистка старых сессий (каждый час)
setInterval(() => {
  const now = Date.now();
  const oneHour = 60 * 60 * 1000;

  sessions.forEach((session, sessionId) => {
    if (!session.desktop && session.overlays.size === 0) {
      const age = now - session.createdAt;
      if (age > oneHour) {
        sessions.delete(sessionId);
        console.log(`🗑️ Удалена старая пустая сессия: ${sessionId} (возраст: ${Math.floor(age / 60000)} минут)`);
      }
    }
  });
}, 60 * 60 * 1000); // каждый час

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('📴 Получен SIGTERM, завершаем работу...');
  
  wss.clients.forEach(client => {
    client.close(1000, 'Server shutting down');
  });

  server.close(() => {
    console.log('✅ Сервер остановлен');
    process.exit(0);
  });
});

// Запуск сервера
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`
  ╔═══════════════════════════════════════════╗
  ║   🚀 TTBoost Relay Server запущен!       ║
  ╠═══════════════════════════════════════════╣
  ║   HTTP:       http://localhost:${PORT}     ║
  ║   WebSocket:  ws://localhost:${PORT}      ║
  ║   Health:     /health                     ║
  ╚═══════════════════════════════════════════╝
  `);
});
