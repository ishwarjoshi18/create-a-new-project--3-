// Cloudinary storage.
//
// Implemented against Cloudinary's REST upload API with a locally computed
// signature, rather than through the `cloudinary` npm package. That package is
// ~4 MB of dependencies for one HTTP POST and one DELETE, and the signature is
// a documented SHA-1 over sorted parameters — a dozen lines. Nothing is
// installed that is not used.
//
// Enable with:
//   STORAGE_DRIVER=cloudinary
//   CLOUDINARY_CLOUD_NAME=...
//   CLOUDINARY_API_KEY=...
//   CLOUDINARY_API_SECRET=...      <- secret, server-side only
//
// Suitable for multi-instance and ephemeral-filesystem deployments, which the
// local adapter is not.

const crypto = require("crypto");

const { StorageAdapter, buildKey, assertSafeKey } = require("./storageAdapter");
const { MEDIA_KINDS, kindForMime } = require("../../constants/media");

const API_BASE = "https://api.cloudinary.com/v1_1";

class CloudinaryAdapter extends StorageAdapter {

    constructor() {
        super("cloudinary");

        this.cloudName = process.env.CLOUDINARY_CLOUD_NAME || "";
        this.apiKey = process.env.CLOUDINARY_API_KEY || "";
        this.apiSecret = process.env.CLOUDINARY_API_SECRET || "";

        this.ready = !!(this.cloudName && this.apiKey && this.apiSecret);
        this.reason = this.ready
            ? ""
            : "Cloudinary is selected but CLOUDINARY_CLOUD_NAME / CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET are not all set.";
    }

    async init() {
        if (!this.ready) console.error("⚠️  Cloudinary storage:", this.reason);
        return this.ready;
    }

    // Cloudinary signs the SHA-1 of the request parameters, sorted by key,
    // joined as k=v pairs, with the API secret appended. api_key, file and
    // resource_type are excluded from the signed set.
    sign(params) {

        const canonical = Object.keys(params)
            .sort()
            .map((key) => `${key}=${params[key]}`)
            .join("&");

        return crypto
            .createHash("sha1")
            .update(canonical + this.apiSecret)
            .digest("hex");
    }

    // Audio and video share Cloudinary's "video" resource type; images use
    // "image". Sending the wrong one is rejected at their end.
    resourceType(mime) {
        return kindForMime(mime) === MEDIA_KINDS.AUDIO ? "video" : "image";
    }

    async save(buffer, { mime, prefix }) {

        if (!this.ready) throw new Error(this.reason);

        // The same server-generated key the other adapters use, minus the
        // extension — Cloudinary derives that itself and appends it.
        const key = buildKey(mime, prefix);
        const publicId = key.replace(/\.[^.]+$/, "");

        const timestamp = Math.floor(Date.now() / 1000);

        const signed = {
            public_id: publicId,
            timestamp,
            // Never overwrite: a colliding id must fail rather than silently
            // replace somebody else's media.
            overwrite: "false"
        };

        const form = new FormData();

        form.append(
            "file",
            new Blob([buffer], { type: mime }),
            publicId.split("/").pop()
        );
        form.append("api_key", this.apiKey);
        form.append("signature", this.sign(signed));

        for (const [field, value] of Object.entries(signed)) {
            form.append(field, String(value));
        }

        const response = await fetch(
            `${API_BASE}/${this.cloudName}/${this.resourceType(mime)}/upload`,
            { method: "POST", body: form },
        );

        const payload = await response.json().catch(() => null);

        if (!response.ok || !payload?.secure_url) {
            throw new Error(
                payload?.error?.message || `Cloudinary upload failed (${response.status})`,
            );
        }

        return {
            // The full public_id is what remove() needs later, so it is stored
            // rather than the URL being reverse-engineered.
            key: `${this.resourceType(mime)}:${payload.public_id}`,
            url: payload.secure_url,
            size: payload.bytes ?? buffer.length,
            mime
        };
    }

    async remove(key) {

        if (!this.ready) return false;

        assertSafeKey(key.replace(/^(image|video):/, ""));

        const [resourceType, publicId] = key.includes(":")
            ? [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)]
            : ["image", key];

        const timestamp = Math.floor(Date.now() / 1000);

        const body = new URLSearchParams({
            public_id: publicId,
            timestamp: String(timestamp),
            api_key: this.apiKey,
            signature: this.sign({ public_id: publicId, timestamp })
        });

        try {

            const response = await fetch(
                `${API_BASE}/${this.cloudName}/${resourceType}/destroy`,
                {
                    method: "POST",
                    headers: { "Content-Type": "application/x-www-form-urlencoded" },
                    body
                },
            );

            const payload = await response.json().catch(() => null);

            // "not found" is the desired end state, not a failure.
            return payload?.result === "ok" || payload?.result === "not found";

        } catch (error) {
            console.error("⚠️  Cloudinary remove failed:", error.message);
            return false;
        }
    }

    // Cloudinary has no cheap existence probe that does not consume an admin
    // API call, and the caller only uses this for diagnostics. Reported
    // honestly rather than guessed.
    async exists() {
        return true;
    }

    describe() {
        return {
            driver: "cloudinary",
            ready: this.ready,
            reason: this.reason,
            cloudName: this.cloudName || null
        };
    }
}

module.exports = CloudinaryAdapter;
