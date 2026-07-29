const { AI_TIMEOUT_MS } = require("../../../constants/ai");

// ==========================================
// OpenAI Adapter
// ==========================================

const DEFAULT_MODEL = "gpt-4o-mini";

const isConfigured = () => Boolean(process.env.OPENAI_API_KEY);

const generate = async ({ system, prompt, json = false }) => {

    const model = process.env.OPENAI_MODEL || DEFAULT_MODEL;
    const baseUrl = process.env.OPENAI_BASE_URL || "https://api.openai.com/v1";

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);

    try {

        const response = await fetch(`${baseUrl}/chat/completions`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${process.env.OPENAI_API_KEY}`
            },
            signal: controller.signal,
            body: JSON.stringify({
                model,
                temperature: 0.4,
                messages: [
                    ...(system ? [{ role: "system", content: system }] : []),
                    { role: "user", content: prompt }
                ],
                ...(json ? { response_format: { type: "json_object" } } : {})
            })
        });

        if (!response.ok) {
            const detail = await response.text().catch(() => "");
            throw new Error(`OpenAI ${response.status}: ${detail.slice(0, 200)}`);
        }

        const data = await response.json();
        const text = data?.choices?.[0]?.message?.content;

        if (!text) throw new Error("OpenAI returned an empty response");

        return text;

    } finally {
        clearTimeout(timer);
    }
};

module.exports = {
    name: "openai",
    isConfigured,
    generate
};
