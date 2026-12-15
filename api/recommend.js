export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed. Use POST." });
  }

  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: "GROQ_API_KEY is missing in Vercel Environment Variables." });
  }

  let body = req.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({ error: "Invalid JSON body." });
    }
  }

  const prompt = (body?.prompt || "").toString().trim();
  if (!prompt) {
    return res.status(400).json({ error: "Prompt is required." });
  }

  try {
    const modelsRes = await fetch("https://api.groq.com/openai/v1/models", {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
    });

    if (!modelsRes.ok) {
      const errText = await modelsRes.text();
      return res.status(502).json({ error: `Groq models request failed: ${errText}` });
    }

    const modelsData = await modelsRes.json();
    const rawModels = Array.isArray(modelsData?.data) ? modelsData.data : [];

    const blockedPattern = /(whisper|guard|orpheus|tts|audio|embedding|vision-only|arabic|saudi)/i;
    const textModels = rawModels
      .map((m) => m?.id)
      .filter((id) => typeof id === "string" && id.length > 0 && !blockedPattern.test(id));

    const scoreModel = (id) => {
      const s = id.toLowerCase();
      let score = 0;
      if (s.includes("70b") || s.includes("120b") || s.includes("405b")) score += 40;
      if (s.includes("llama-4") || s.includes("llama4")) score += 35;
      if (s.includes("qwen") || s.includes("gpt-oss") || s.includes("deepseek")) score += 30;
      if (s.includes("versatile") || s.includes("instruct")) score += 20;
      if (s.includes("8b")) score += 10;
      return score;
    };

    const candidates = [...textModels].sort((a, b) => scoreModel(b) - scoreModel(a)).slice(0, 3);
    if (!candidates.length) {
      candidates.push("llama-3.3-70b-versatile");
    }

    const systemPrompt = [
      "Ты — помощник по подбору фильмов.",
      "Отвечай СТРОГО валидным JSON-массивом из 4 реальных фильмов без markdown-оформления и пояснений вне JSON.",
      "Каждый элемент массива должен иметь поля: \"title\" (строка, название фильма на русском или оригинале), \"year\" (число, год выхода), \"reason\" (строка, 1-2 коротких предложения почему фильм подходит под запрос).",
    ].join(" ");

    let lastError = "All model attempts failed.";

    for (const model of candidates) {
      const chatRes = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          temperature: 0.35,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: `Запрос пользователя: ${prompt}` },
          ],
        }),
      });

      const chatJson = await chatRes.json().catch(() => null);
      if (!chatRes.ok) {
        lastError = chatJson?.error?.message || `HTTP ${chatRes.status} on ${model}`;
        continue;
      }

      const content = chatJson?.choices?.[0]?.message?.content || "";
      const match = content.match(/\[[\s\S]*\]/);
      if (!match) {
        lastError = `Model ${model} did not return a JSON array.`;
        continue;
      }

      try {
        const parsed = JSON.parse(match[0]);
        if (!Array.isArray(parsed) || !parsed.length) {
          lastError = `Empty movie list from ${model}.`;
          continue;
        }

        const movies = parsed.slice(0, 6).map((item) => ({
          title: String(item?.title || "Без названия").trim(),
          year: Number(item?.year) || "",
          reason: String(item?.reason || "").trim(),
        }));

        return res.status(200).json({ movies, modelUsed: model });
      } catch {
        lastError = `JSON parse error from ${model}.`;
      }
    }

    return res.status(502).json({ error: lastError });
  } catch (err) {
    return res.status(500).json({ error: err?.message || "Unexpected server error." });
  }
}
