export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Only POST' });

  try {
    const { prompt } = req.body;
    const headers = {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${process.env.GROQ_API_KEY}`
    };

    const modelsRes = await fetch('https://api.groq.com/openai/v1/models', { headers });
    const modelsData = await modelsRes.json();

    if (modelsData.error) {
      return res.status(500).json({ error: modelsData.error.message });
    }

    const blockedKeywords = [
      'whisper', 'guard', 'orpheus', 'tts', 'audio', 'speech',
      'arabic', 'saudi', 'embed', 'moderation', 'vision-only'
    ];

    // Оцениваем модели по "уму": крупнее/новее/инструктивные выше, мелкие 8b/1b/3b ниже
    const scoreModel = (id) => {
      const s = id.toLowerCase();
      let score = 0;

      if (s.includes('70b') || s.includes('120b') || s.includes('405b')) score += 60;
      else if (s.includes('32b') || s.includes('27b') || s.includes('24b')) score += 45;
      else if (s.includes('17b') || s.includes('14b')) score += 35;
      else if (s.includes('8b') || s.includes('9b')) score += 15;
      else if (s.includes('1b') || s.includes('3b')) score -= 30;

      if (s.includes('llama-4') || s.includes('llama4')) score += 35;
      if (s.includes('qwen')) score += 25;
      if (s.includes('gpt-oss')) score += 25;
      if (s.includes('deepseek')) score += 25;
      if (s.includes('gemma')) score += 15;
      if (s.includes('versatile') || s.includes('instruct')) score += 15;
      if (s.includes('instant')) score -= 5;

      return score;
    };

    const candidates = (modelsData.data || [])
      .map(m => m.id)
      .filter(id => {
        const s = id.toLowerCase();
        return !blockedKeywords.some(k => s.includes(k));
      })
      .sort((a, b) => scoreModel(b) - scoreModel(a));

    const systemPrompt = [
      'Ты опытный киновед. Посоветуй 4 реально существующих, известных фильма под запрос пользователя.',
      'Строго не выдумывай фильмы и не путай годы выхода.',
      'Пиши кратко: название на русском, год, и 1 короткое предложение (до 12 слов), почему стоит глянуть.',
      'Отвечай СТРОГО валидным JSON без ```json и без лишнего текста.',
      'Формат: [{"title":"Название","year":"2020","reason":"Короткая причина."}]'
    ].join(' ');

    let lastError = 'Не удалось получить ответ от моделей';

    for (const modelId of candidates) {
      try {
        const response = await fetch('[https://api.groq.com/openai/v1/chat/completions](https://api.groq.com/openai/v1/chat/completions)', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: modelId,
            temperature: 0.35,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: prompt }
            ]
          })
        });

        const data = await response.json();
        const content = data.choices?.[0]?.message?.content;

        if (!data.error && content) {
          const cleaned = content
            .replace(/```json/gi, '')
            .replace(/```/g, '')
            .trim();

          // Вырезаем JSON-массив, даже если модель добавила пару слов вокруг
          const match = cleaned.match(/\[[\s\S]*\]/);
          const jsonCandidate = match ? match[0] : cleaned;

          try {
            const parsed = JSON.parse(jsonCandidate);
            const movies = Array.isArray(parsed) ? parsed : parsed.movies;
            if (Array.isArray(movies) && movies.length > 0) {
              return res.status(200).json({ movies, modelUsed: modelId });
            }
          } catch (_) {
            // Если JSON не распарсился, пробуем следующую сильную модель
            lastError = `${modelId}: некорректный формат ответа`;
          }
        } else if (data.error?.message) {
          lastError = `${modelId}: ${data.error.message}`;
        }
      } catch (e) {
        lastError = `${modelId}: ${e.message}`;
      }
    }

    return res.status(500).json({ error: lastError });
  } catch (err) {
    return res.status(500).json({ error: 'Ошибка сервера: ' + err.message });
  }
}
