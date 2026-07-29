// Storage driver resolution.
//
// One place that decides which adapter is active, so every caller does
// `getStorage()` and none of them knows or cares which provider is behind it.
//
//   STORAGE_DRIVER=local       (default — no configuration needed)
//   STORAGE_DRIVER=cloudinary
//   STORAGE_DRIVER=s3
//
// Adding a provider means adding one file and one line here.

const LocalStorageAdapter = require("./localAdapter");
const CloudinaryAdapter = require("./cloudinaryAdapter");
const S3Adapter = require("./s3Adapter");

const { STORAGE_DRIVER } = require("../../constants/media");

const ADAPTERS = {
    local: LocalStorageAdapter,
    cloudinary: CloudinaryAdapter,
    s3: S3Adapter
};

let instance = null;

const getStorage = () => {

    if (instance) return instance;

    const Adapter = ADAPTERS[STORAGE_DRIVER];

    if (!Adapter) {
        // An unknown driver falls back to local rather than leaving uploads
        // dead. A typo in an env var should degrade, not disable the feature.
        console.error(
            `⚠️  Unknown STORAGE_DRIVER "${STORAGE_DRIVER}". Falling back to local storage.`,
        );
        instance = new LocalStorageAdapter();
    } else {
        instance = new Adapter();
    }

    return instance;
};

/**
 * Called once at startup so a misconfiguration is reported before the first
 * upload, not during one.
 */
const initStorage = async () => {

    const storage = getStorage();

    const ok = await storage.init();

    const described = storage.describe();

    if (ok) {
        console.log(`📦 Storage    : ${described.driver} ready`);
    } else {
        console.warn(`⚠️  Storage    : ${described.driver} unavailable — ${described.reason}`);
    }

    return ok;
};

const describeStorage = () => getStorage().describe();

module.exports = {
    getStorage,
    initStorage,
    describeStorage
};
