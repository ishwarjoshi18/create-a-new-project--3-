const gemini = require("./gemini");
const openai = require("./openai");
const ollama = require("./ollama");

const { AI_PROVIDERS } = require("../../../constants/ai");

// ==========================================
// Provider Resolution
// ==========================================
//
// Switching provider is an environment change only:
//
//   AI_PROVIDER=gemini   GEMINI_API_KEY=...   [GEMINI_MODEL=...]
//   AI_PROVIDER=openai   OPENAI_API_KEY=...   [OPENAI_MODEL=...]
//   AI_PROVIDER=ollama   [OLLAMA_HOST=...]    [OLLAMA_MODEL=...]
//   AI_PROVIDER=none     (or unset)
//
// Business logic never references a provider directly.

const REGISTRY = {
    [AI_PROVIDERS.GEMINI]: gemini,
    [AI_PROVIDERS.OPENAI]: openai,
    [AI_PROVIDERS.OLLAMA]: ollama
};

// Returns the active provider, or null when the deterministic engine should
// run alone. Never throws: a misconfigured provider degrades, not crashes.
const resolveProvider = () => {

    const requested = (process.env.AI_PROVIDER || AI_PROVIDERS.NONE)
        .trim()
        .toLowerCase();

    if (!requested || requested === AI_PROVIDERS.NONE) return null;

    const provider = REGISTRY[requested];

    if (!provider) {
        console.warn(
            `⚠️  Unknown AI_PROVIDER "${requested}". Falling back to the deterministic engine.`
        );
        return null;
    }

    if (!provider.isConfigured()) {
        console.warn(
            `⚠️  AI provider "${requested}" is selected but not configured. Using the deterministic engine.`
        );
        return null;
    }

    return provider;
};

const describeProvider = () => {

    const provider = resolveProvider();

    return {
        provider: provider?.name || AI_PROVIDERS.NONE,
        llmEnabled: !!provider
    };
};

module.exports = {
    resolveProvider,
    describeProvider
};
