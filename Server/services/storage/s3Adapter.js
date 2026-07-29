// S3 (and S3-compatible) storage.
//
// Uses @aws-sdk/client-s3, which is NOT a dependency of this project — it is
// ~15 MB and useless to anyone running the local or Cloudinary adapter. It is
// required lazily, so selecting this driver without installing the SDK
// produces a clear instruction instead of a crash at startup:
//
//   npm install @aws-sdk/client-s3
//
// Enable with:
//   STORAGE_DRIVER=s3
//   S3_BUCKET=...
//   S3_REGION=...
//   AWS_ACCESS_KEY_ID=...          <- secret
//   AWS_SECRET_ACCESS_KEY=...      <- secret
//   S3_ENDPOINT=...                (optional: MinIO, R2, Spaces)
//   S3_PUBLIC_BASE_URL=...         (optional: CloudFront or a custom domain)

const { StorageAdapter, buildKey, assertSafeKey } = require("./storageAdapter");

class S3Adapter extends StorageAdapter {

    constructor() {
        super("s3");

        this.bucket = process.env.S3_BUCKET || "";
        this.region = process.env.S3_REGION || process.env.AWS_REGION || "";
        this.endpoint = process.env.S3_ENDPOINT || "";
        this.publicBaseUrl = (process.env.S3_PUBLIC_BASE_URL || "").replace(/\/$/, "");

        this.client = null;
        this.sdk = null;
        this.ready = false;
        this.reason = "";

        if (!this.bucket || !this.region) {
            this.reason =
                "S3 is selected but S3_BUCKET / S3_REGION are not set.";
            return;
        }

        try {

            // eslint-disable-next-line global-require, import/no-extraneous-dependencies
            this.sdk = require("@aws-sdk/client-s3");

            this.client = new this.sdk.S3Client({
                region: this.region,
                // Set for MinIO / Cloudflare R2 / DigitalOcean Spaces, which
                // need path-style addressing.
                ...(this.endpoint
                    ? { endpoint: this.endpoint, forcePathStyle: true }
                    : {})
            });

            this.ready = true;

        } catch (error) {

            this.reason = error.code === "MODULE_NOT_FOUND"
                ? "S3 is selected but @aws-sdk/client-s3 is not installed. Run: npm install @aws-sdk/client-s3"
                : `S3 client failed to initialise: ${error.message}`;
        }
    }

    async init() {
        if (!this.ready) console.error("⚠️  S3 storage:", this.reason);
        return this.ready;
    }

    urlFor(key) {

        if (this.publicBaseUrl) return `${this.publicBaseUrl}/${key}`;

        if (this.endpoint) {
            return `${this.endpoint.replace(/\/$/, "")}/${this.bucket}/${key}`;
        }

        return `https://${this.bucket}.s3.${this.region}.amazonaws.com/${key}`;
    }

    async save(buffer, { mime, prefix }) {

        if (!this.ready) throw new Error(this.reason);

        const key = buildKey(mime, prefix);

        await this.client.send(
            new this.sdk.PutObjectCommand({
                Bucket: this.bucket,
                Key: key,
                Body: buffer,
                ContentType: mime,
                // Forces the browser to treat the object as the declared type
                // rather than sniffing it — the same defence the local adapter
                // gets from its static-file headers.
                ContentDisposition: "inline",
                CacheControl: "public, max-age=31536000, immutable"
            }),
        );

        return { key, url: this.urlFor(key), size: buffer.length, mime };
    }

    async remove(key) {

        if (!this.ready) return false;

        try {
            await this.client.send(
                new this.sdk.DeleteObjectCommand({
                    Bucket: this.bucket,
                    Key: assertSafeKey(key)
                }),
            );
            return true;
        } catch (error) {
            console.error("⚠️  S3 remove failed:", error.message);
            return false;
        }
    }

    async exists(key) {

        if (!this.ready) return false;

        try {
            await this.client.send(
                new this.sdk.HeadObjectCommand({
                    Bucket: this.bucket,
                    Key: assertSafeKey(key)
                }),
            );
            return true;
        } catch {
            return false;
        }
    }

    describe() {
        return {
            driver: "s3",
            ready: this.ready,
            reason: this.reason,
            bucket: this.bucket || null,
            region: this.region || null,
            endpoint: this.endpoint || null
        };
    }
}

module.exports = S3Adapter;
