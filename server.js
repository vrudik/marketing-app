import express from "express";
import fetch from "node-fetch";
import cors from "cors";

const app = express();
const PORT = process.env.PORT || 3000;

// Yandex Wordstat config
const WORDSTAT_BASE_URL = "https://api.wordstat.yandex.net/v1/topRequests";
const YANDEX_CLIENT_ID = process.env.YANDEX_CLIENT_ID || "04991f30e2054a69835da29c2527bc17";
const YANDEX_OAUTH_TOKEN = process.env.YANDEX_OAUTH_TOKEN || null;

app.use(cors());
app.use(express.json());
app.use(express.static("public"));

// Simple health check
app.get("/health", (_req, res) => {
  res.json({ status: "ok", hasToken: !!YANDEX_OAUTH_TOKEN });
});

// Endpoint для получения URL авторизации Yandex OAuth
app.get("/api/auth-url", (_req, res) => {
  const redirectUri = encodeURIComponent(`http://localhost:${PORT}/auth/callback`);
  const authUrl = `https://oauth.yandex.ru/authorize?response_type=token&client_id=${YANDEX_CLIENT_ID}&redirect_uri=${redirectUri}`;
  res.json({ 
    authUrl,
    instructions: "Откройте этот URL в браузере, авторизуйтесь и скопируйте access_token из адресной строки после редиректа."
  });
});

// Proxy endpoint to query Wordstat by phrase
app.post("/api/wordstat", async (req, res) => {
  try {
    if (!YANDEX_OAUTH_TOKEN) {
      return res.status(401).json({ 
        error: "OAuth токен не настроен. Установите переменную окружения YANDEX_OAUTH_TOKEN или получите токен через /api/auth-url",
        needsAuth: true
      });
    }

    const { phrase } = req.body || {};
    if (!phrase || typeof phrase !== "string" || !phrase.trim()) {
      return res.status(400).json({ error: "Поле 'phrase' обязательно и не может быть пустым." });
    }

    const body = {
      phrase: phrase.trim()
      // при необходимости можно добавить regions / devices и др. параметры
    };

    const response = await fetch(WORDSTAT_BASE_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json;charset=utf-8",
        "Authorization": `Bearer ${YANDEX_OAUTH_TOKEN}`
      },
      body: JSON.stringify(body)
    });

    const responseText = await response.text().catch(() => "");
    
    if (!response.ok) {
      let errorDetails = responseText;
      try {
        const parsed = JSON.parse(responseText);
        errorDetails = parsed.error || parsed.message || responseText;
      } catch (e) {
        // Оставляем как есть
      }

      return res.status(response.status).json({
        error: "Ошибка при обращении к Yandex Wordstat API",
        status: response.status,
        details: errorDetails,
        hint: response.status === 401 || response.status === 403 
          ? "Проверьте правильность OAuth токена. Получите новый токен через /api/auth-url"
          : null
      });
    }

    let data;
    try {
      data = JSON.parse(responseText);
    } catch (e) {
      return res.status(500).json({ 
        error: "Не удалось распарсить ответ от API",
        details: responseText.substring(0, 200)
      });
    }

    // Формат, если использовался параметр phrase: объект с полями requestPhrase, totalCount и т.д.
    // https://yandex.com/support2/wordstat/ru/content/api-structure
    const totalCount = data?.totalCount ?? null;

    res.json({
      phrase: phrase.trim(),
      totalCount,
      raw: data
    });
  } catch (err) {
    console.error("Wordstat proxy error:", err);
    res.status(500).json({ error: "Внутренняя ошибка сервера", details: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT}`);
});

