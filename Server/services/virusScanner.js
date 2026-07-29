// Virus scanning hook.
//
// An abstraction with a deliberately honest default. No scanner ships with
// this project, so the default returns "pending" — NOT "clean".
//
// That distinction is the entire point of this file. A stub that returned
// "clean" would put a green tick on unscanned files and quietly convert a
// missing security control into a false assurance, which is worse than having
// no control at all. "pending" is surfaced through the API so a reviewer or a
// UI can decide what to do about unscanned media.
//
// To enable real scanning, set SCANNER_DRIVER and implement or configure the
// matching adapter below:
//
//   SCANNER_DRIVER=clamav   CLAMAV_HOST=... CLAMAV_PORT=3310
//   SCANNER_DRIVER=http     SCANNER_URL=https://...   (any scan-as-a-service)
//
// Scanning runs AFTER the object is stored and never blocks the upload
// response: a slow scanner must not make reporting an incident slow. An
// infected result quarantines the object afterwards.

const net = require("net");

const SCANNER_DRIVER = (process.env.SCANNER_DRIVER || "none").toLowerCase();

const SCAN_TIMEOUT_MS = Number(process.env.SCAN_TIMEOUT_MS) || 10000;

// ==========================================
// Results
// ==========================================

const result = (status, report = "") => ({ status, report });

const PENDING = () =>
    result(
        "pending",
        "No virus scanner is configured (SCANNER_DRIVER=none). This file has NOT been scanned.",
    );

// ==========================================
// ClamAV (clamd INSTREAM)
// ==========================================
//
// Speaks clamd's wire protocol directly: zINSTREAM\0, then length-prefixed
// chunks, then a zero-length terminator. No npm package needed for what is
// twenty lines of socket work.

const scanWithClamAV = (buffer) =>
    new Promise((resolve) => {

        const host = process.env.CLAMAV_HOST || "127.0.0.1";
        const port = Number(process.env.CLAMAV_PORT) || 3310;

        const socket = new net.Socket();
        let response = "";
        let settled = false;

        const finish = (value) => {
            if (settled) return;
            settled = true;
            socket.destroy();
            resolve(value);
        };

        socket.setTimeout(SCAN_TIMEOUT_MS);

        socket.on("timeout", () =>
            finish(result("error", `Scanner timed out after ${SCAN_TIMEOUT_MS}ms`)));

        socket.on("error", (error) =>
            finish(result("error", `Scanner unreachable: ${error.message}`)));

        socket.on("data", (chunk) => {
            response += chunk.toString("utf8");
        });

        socket.on("close", () => {

            if (settled) return;

            const text = response.trim();

            if (!text) return finish(result("error", "Scanner returned no response"));
            if (text.includes("OK") && !text.includes("FOUND")) return finish(result("clean", text));
            if (text.includes("FOUND")) return finish(result("infected", text));

            finish(result("error", text));
        });

        socket.connect(port, host, () => {

            socket.write("zINSTREAM\0");

            // Length-prefixed chunks, 64 KB each.
            const CHUNK = 64 * 1024;

            for (let offset = 0; offset < buffer.length; offset += CHUNK) {
                const slice = buffer.subarray(offset, offset + CHUNK);
                const header = Buffer.alloc(4);
                header.writeUInt32BE(slice.length, 0);
                socket.write(header);
                socket.write(slice);
            }

            // Zero-length chunk terminates the stream.
            socket.write(Buffer.from([0, 0, 0, 0]));
        });
    });

// ==========================================
// Generic HTTP scanner
// ==========================================
//
// For any scan-as-a-service that accepts the raw bytes and answers with JSON
// containing an `infected` boolean.

const scanWithHttp = async (buffer, mime) => {

    const url = process.env.SCANNER_URL;

    if (!url) return result("error", "SCANNER_URL is not set");

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), SCAN_TIMEOUT_MS);

    try {

        const response = await fetch(url, {
            method: "POST",
            headers: {
                "Content-Type": mime || "application/octet-stream",
                ...(process.env.SCANNER_API_KEY
                    ? { Authorization: `Bearer ${process.env.SCANNER_API_KEY}` }
                    : {})
            },
            body: buffer,
            signal: controller.signal
        });

        if (!response.ok) {
            return result("error", `Scanner responded ${response.status}`);
        }

        const payload = await response.json().catch(() => null);

        if (payload?.infected === true) {
            return result("infected", payload.report || payload.virus || "Threat detected");
        }

        if (payload?.infected === false) {
            return result("clean", payload.report || "No threat detected");
        }

        return result("error", "Scanner response could not be interpreted");

    } catch (error) {

        return result(
            "error",
            error.name === "AbortError"
                ? `Scanner timed out after ${SCAN_TIMEOUT_MS}ms`
                : error.message,
        );

    } finally {
        clearTimeout(timer);
    }
};

// ==========================================
// Public API
// ==========================================

/**
 * Scans a buffer.
 *
 * Never throws. Returns { status, report } where status is one of
 * pending | clean | infected | error | skipped.
 *
 * A scanner that is down returns "error", not "clean" — an unavailable control
 * must never read as a passed one.
 */
const scan = async (buffer, mime) => {

    if (SCANNER_DRIVER === "none") return PENDING();

    if (!Buffer.isBuffer(buffer) || !buffer.length) {
        return result("skipped", "Nothing to scan");
    }

    try {

        if (SCANNER_DRIVER === "clamav") return await scanWithClamAV(buffer);
        if (SCANNER_DRIVER === "http") return await scanWithHttp(buffer, mime);

        return result("error", `Unknown SCANNER_DRIVER "${SCANNER_DRIVER}"`);

    } catch (error) {

        return result("error", error.message);
    }
};

const isScannerConfigured = () => SCANNER_DRIVER !== "none";

const describeScanner = () => ({
    driver: SCANNER_DRIVER,
    configured: isScannerConfigured(),
    // Said out loud rather than implied by a status enum nobody reads.
    note: isScannerConfigured()
        ? ""
        : "No virus scanner configured. Uploads are format-validated and executable-rejected, but not scanned for malware."
});

module.exports = {
    scan,
    isScannerConfigured,
    describeScanner
};
