const crypto = require("crypto");

const ApiError = require("./ApiError");

// ==========================================
// Prefixed ID Generation
// ==========================================
//
// Replaces the previously duplicated generateSheildId / generateGuardianId,
// which shared identical logic and differed only in prefix.
//
// The 6 digit space is small enough that collisions are realistic, so
// generateUniqueId re-rolls against the collection before returning.

const ID_PREFIX = {
    USER: "SHD",
    GUARDIAN: "GRD"
};

const generateId = (prefix) => `${prefix}-${crypto.randomInt(100000, 1000000)}`;

const generateUniqueId = async (Model, field, prefix, attempts = 5) => {

    for (let attempt = 0; attempt < attempts; attempt += 1) {

        const candidate = generateId(prefix);

        const exists = await Model.exists({ [field]: candidate });

        if (!exists) return candidate;
    }

    throw new ApiError(500, "Could not generate a unique ID. Please try again.");
};

module.exports = {
    ID_PREFIX,
    generateId,
    generateUniqueId
};
