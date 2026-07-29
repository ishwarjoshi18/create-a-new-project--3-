// Local filesystem storage.
//
// The default adapter: it needs no account, no key and no network, so incident
// media works the moment the server starts. It is genuinely usable for a
// single-node deployment with a persistent disk.
//
// It is NOT right for a multi-instance deployment or an ephemeral filesystem
// (Render, Heroku, most container platforms), where each instance would hold a
// different subset of the files and a redeploy would lose all of them. Say so
// at startup rather than letting it be discovered when images 404 — see
// describe(), which the health endpoint surfaces.

const fs = require("fs/promises");
const path = require("path");

const { StorageAdapter, buildKey, assertSafeKey } = require("./storageAdapter");
const { LOCAL_UPLOAD_DIR, LOCAL_PUBLIC_PATH } = require("../../constants/media");

class LocalStorageAdapter extends StorageAdapter {

    constructor() {
        super("local");

        // Resolved once, against the Server directory rather than the process
        // CWD, so the location does not change with how the server was
        // launched.
        this.root = path.isAbsolute(LOCAL_UPLOAD_DIR)
            ? LOCAL_UPLOAD_DIR
            : path.resolve(__dirname, "..", "..", LOCAL_UPLOAD_DIR);

        this.publicPath = LOCAL_PUBLIC_PATH;
        this.ready = false;
        this.reason = "";
    }

    // Called once at startup. Creating the directory lazily on first upload
    // would turn a permissions problem into a failed incident report.
    async init() {
        try {
            await fs.mkdir(this.root, { recursive: true });
            this.ready = true;
            return true;
        } catch (error) {
            this.reason = `Upload directory is not writable: ${error.message}`;
            console.error("⚠️  Local storage:", this.reason);
            return false;
        }
    }

    // Resolves a key to an absolute path, and verifies the result is still
    // inside the upload root.
    //
    // assertSafeKey has already rejected traversal in the key itself. This is
    // the second, independent check — on the RESOLVED path — because that is
    // what actually determines which file is written. Two cheap checks either
    // side of path.join is the right amount of paranoia for the one place in
    // this codebase where user-initiated input reaches the filesystem.
    resolvePath(key) {

        const safeKey = assertSafeKey(key);

        const absolute = path.resolve(this.root, safeKey);

        const rootWithSep = this.root.endsWith(path.sep)
            ? this.root
            : this.root + path.sep;

        if (!absolute.startsWith(rootWithSep)) {
            throw new Error("Resolved path escapes the upload root");
        }

        return absolute;
    }

    async save(buffer, { mime, prefix }) {

        if (!this.ready) {
            await this.init();
            if (!this.ready) throw new Error(this.reason || "Local storage unavailable");
        }

        const key = buildKey(mime, prefix);
        const absolute = this.resolvePath(key);

        await fs.mkdir(path.dirname(absolute), { recursive: true });

        // "wx" fails if the file already exists. The key is 128 bits of
        // randomness so a collision is not realistic, but silently overwriting
        // somebody else's media if one ever happened would be far worse than
        // an error.
        await fs.writeFile(absolute, buffer, { flag: "wx" });

        return {
            key,
            // Relative URL: the API and the uploads are served from the same
            // origin, so this works behind any host or tunnel without a
            // configured base URL to get wrong.
            url: `${this.publicPath}/${key}`,
            size: buffer.length,
            mime
        };
    }

    async remove(key) {
        try {
            await fs.unlink(this.resolvePath(key));
            return true;
        } catch (error) {
            // Already gone is the desired end state, not a failure.
            if (error.code === "ENOENT") return true;
            console.error("⚠️  Local storage remove failed:", error.message);
            return false;
        }
    }

    async exists(key) {
        try {
            await fs.access(this.resolvePath(key));
            return true;
        } catch {
            return false;
        }
    }

    describe() {
        return {
            driver: "local",
            ready: this.ready,
            reason: this.reason,
            root: this.root,
            publicPath: this.publicPath,
            // Stated plainly so an operator is not surprised in production.
            warning:
                "Local storage is per-instance and does not survive an ephemeral filesystem. Use the S3 or Cloudinary adapter for multi-instance or container deployments."
        };
    }
}

module.exports = LocalStorageAdapter;
