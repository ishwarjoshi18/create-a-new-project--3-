// ==========================================
// Centralized Response Formatting
// ==========================================
//
// Every response in the API has the shape:
//
//   { success: <boolean>, message?: <string>, ...payload }
//
// `data` is spread at the top level (rather than nested under a "data" key)
// so that existing response shapes stay exactly as they were, e.g.
//   { success, message, token, user }
//   { success, totalJourneys, journeys }

const sendSuccess = (res, { status = 200, message, data = {} } = {}) => {

    const body = { success: true };

    if (message) body.message = message;

    Object.assign(body, data);

    return res.status(status).json(body);
};

const sendError = (res, { status = 500, message = "Internal Server Error", data = {} } = {}) => {

    const body = { success: false, message };

    Object.assign(body, data);

    return res.status(status).json(body);
};

module.exports = {
    sendSuccess,
    sendError
};
