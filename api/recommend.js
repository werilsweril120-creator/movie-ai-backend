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

    const candidates = (modelsData.data || [])
      .map(m => m.id)
      .filter(id =>
        !id.includes('whisper') &&
        !id.includes('guard') &&
        !id.includes('orpheus') &&
        !id.includes('tts') &&
        !id.includes('audio')
      );

    let lastError = 'Не удалось подобрать модель';

    for (const modelId of candidates) {
      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: modelId,
          messages: [
            {
              role: 'system',
              content: 'Ты киноман. Посоветуй 1-3 фильма под запрос пользователя. Пиши кратко, с годом выхода и парой слов, почему стоит глянуть.'
            },
            { role: 'user', content: prompt }
          ]
        })
      });

      const data = await response.json();

      if (!data.error && data.choices?.[0]?.message?.content) {
        return res.status(200).json({
          recommendation: data.choices[0].message.content,
          modelUsed: modelId
        });
      }

      if (data.error?.message) {
        lastError = `${modelId}: ${data.error.message}`;
      }
    }

    return res.status(500).json({ error: lastError });
  } catch (err) {
    return res.status(500).json({ error: 'Ошибка сервера: ' + err.message });
  }
}
