// Grant or revoke moderation privilege.
//
// Deliberately a SCRIPT, not an API endpoint.
//
// An endpoint that can promote an account is an endpoint that can be abused to
// promote one — through a privilege-escalation bug, a stolen admin token, or a
// mis-scoped route. Moderation on this product means deciding whether a
// woman's harassment report stays visible, so the only way to grant it is
// shell access to the server.
//
// Usage:
//   node scripts/grantAdmin.js <email>
//   node scripts/grantAdmin.js <email> --revoke
//   node scripts/grantAdmin.js --list

require("dotenv").config();

const mongoose = require("mongoose");

const connectDB = require("../config/db");
const User = require("../models/User");

const run = async () => {

    const args = process.argv.slice(2);
    const listOnly = args.includes("--list");
    const revoke = args.includes("--revoke");
    const email = args.find((arg) => !arg.startsWith("--"));

    if (!listOnly && !email) {
        console.error("Usage: node scripts/grantAdmin.js <email> [--revoke]");
        console.error("       node scripts/grantAdmin.js --list");
        process.exit(1);
    }

    await connectDB();

    if (listOnly) {

        const admins = await User.find({ isAdmin: true })
            .select("fullName email sheildId")
            .lean();

        if (!admins.length) {
            console.log("No accounts currently hold moderation privilege.");
        } else {
            console.log(`${admins.length} moderator account(s):`);
            for (const admin of admins) {
                console.log(`  • ${admin.fullName} <${admin.email}> (${admin.sheildId})`);
            }
        }

        await mongoose.disconnect();
        return;
    }

    const user = await User.findOne({ email: email.trim().toLowerCase() });

    if (!user) {
        console.error(`No account found for ${email}`);
        await mongoose.disconnect();
        process.exit(1);
    }

    user.isAdmin = !revoke;
    await user.save();

    console.log(
        revoke
            ? `✅ Revoked moderation privilege from ${user.fullName} <${user.email}>`
            : `✅ Granted moderation privilege to ${user.fullName} <${user.email}>`,
    );

    // Said explicitly, because the reason it is true is not obvious: the flag
    // is read from the database on every admin request rather than baked into
    // the JWT, so a change takes effect on the very next request instead of
    // waiting out a 7-day token.
    console.log("   Takes effect immediately — no re-login required.");

    await mongoose.disconnect();
};

run().catch((error) => {
    console.error("❌ Failed:", error.message);
    process.exit(1);
});
