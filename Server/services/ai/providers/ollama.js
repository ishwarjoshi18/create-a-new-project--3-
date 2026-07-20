const { AI_TIMEOUT_MS } = require("../../../constants/ai");

// ==========================================
// Ollama Adapter (local models)
// ==========================================
//
// No API key: presence is decided by OLLAMA_HOST being reachable, so this is
// treated as configured whenever the provider is explicitly selected.

const DEFAULT_MODEL = "llama3.2";
const DEFAULT_HOST = "http://localhost:11434";

const isConfigured = () =>
    Boolean(process.env.OLLAMA_HOST || process.env.OLLAMA_MODEL) ||
    process.env.AI_PROVIDER === "ollama";

const generate = async ({ system, prompt, json = false }) => {

    const model = process.env.OLLAMA_MODEL || DEFAULT_MODEL;
    const host = (process.env.OLLAMA_HOST || DEFAULT_HOST).replace(/\/$/, "");

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);

    try {

        const response = await fetch(`${host}/api/chat`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: controller.signal,
            body: JSON.stringify({
                model,
                stream: false,
                ...(json ? { format: "json" } : {}),
                options: { temperature: 0.4 },
                messages: [
                    ...(system ? [{ role: "system", content: system }] : []),
                    { role: "user", content: prompt }
                ]
            })
        });

        if (!response.ok) {
            const detail = await response.text().catch(() => "");
            throw new Error(`Ollama ${response.status}: ${detail.slice(0, 200)}`);
        }

        const data = await response.json();
        const text = data?.message?.content;

        if (!text) throw new Error("Ollama returned an empty response");

        return text;

    } finally {
        clearTimeout(timer);
    }
};

module.exports = {
    name: "ollama",
    isConfigured,
    generate
};
