const ApiError = require("../utils/ApiError");

const { ANALYTICS } = require("../constants/safety");

// ==========================================
// Analytics Query Validation
// ==========================================
//
// ?days= is optional and overrides the default window. Bounded so a caller
// cannot request an unbounded aggregation over the whole collection.

const validateAnalyticsQuery = (query, defaultDays) => {

    const raw = query?.days;

    if (raw === undefined || raw === null || raw === "") {
        return { days: defaultDays };
    }

    const days = Number(raw);

    if (!Number.isInteger(days) || days < ANALYTICS.MIN_DAYS || days > ANALYTICS.MAX_DAYS) {
        throw ApiError.badRequest(
            `days must be an integer between ${ANALYTICS.MIN_DAYS} and ${ANALYTICS.MAX_DAYS}`
        );
    }

    return { days };
};

module.exports = {
    validateAnalyticsQuery
};
