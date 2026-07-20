// ==========================================
// Async Route Wrapper
// ==========================================
//
// Express 5 forwards rejected promises to the error handler automatically,
// but wrapping keeps the behaviour explicit and portable, and removes the
// need for a try/catch block in every single controller.

const asyncHandler = (handler) => (req, res, next) =>
    Promise.resolve(handler(req, res, next)).catch(next);

module.exports = asyncHandler;
