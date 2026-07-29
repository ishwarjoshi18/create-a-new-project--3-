const { AI_TIMEOUT_MS } = require("../../../constants/ai");

// ==========================================
// Google Gemini Adapter
// ==========================================

// Alias rather than a pinned version: pinned models get retired and, on the
// free tier, some carry a zero quota (gemini-2.0-flash returns HTTP 429
// "limit: 0"). The alias always resolves to the current usable flash model.
// Override with GEMINI_MODEL when you need a specific version.
const DEFAULT_MODEL = "gemini-flash-latest";

const BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models";

const isConfigured = () => Boolean(process.env.GEMINI_API_KEY);

const generate = async ({ system, prompt, json = false }) => {

    const model = process.env.GEMINI_MODEL || DEFAULT_MODEL;
    const key = process.env.GEMINI_API_KEY;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);

    try {

        const response = await fetch(
            `${BASE_URL}/${model}:generateContent?key=${key}`,
            {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                signal: controller.signal,
                body: JSON.stringify({
                    system_instruction: system
                        ? { parts: [{ text: system }] }
                        : undefined,
                    contents: [{ role: "user", parts: [{ text: prompt }] }],
                    generationConfig: {
                        temperature: 0.4,
                        ...(json ? { responseMimeType: "application/json" } : {})
                    }
                })
            }
        );

        if (!response.ok) {
            const detail = await response.text().catch(() => "");
            throw new Error(`Gemini ${response.status}: ${detail.slice(0, 200)}`);
        }

        const data = await response.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;

        if (!text) throw new Error("Gemini returned an empty response");

        return text;

    } finally {
        clearTimeout(timer);
    }
};

module.exports = {
    name: "gemini",
    isConfigured,
    generate
};
