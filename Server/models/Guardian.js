const mongoose = require("mongoose");

const guardianSchema = new mongoose.Schema(
    {
        guardianId: {
            type: String,
            unique: true,
            required: true,
            index: true
        },

        // The SHEild ID of the protected user. Indexed because the dashboard
        // resolves the linked user through this field.
        sheildId: {
            type: String,
            required: true,
            index: true
        },

        guardianName: {
            type: String,
            required: true,
            trim: true
        },

        phone: {
            type: String,
            required: true,
            unique: true,
            match: /^[0-9]{10}$/
        },

        // Optional. Intentionally NOT unique: it defaults to "" and a unique
        // index would reject every guardian registered without an email.
        email: {
            type: String,
            default: "",
            lowercase: true,
            trim: true,
            index: true
        },

        // Optional: a guardian added by the user via POST /api/guardian/add is
        // a contact, not an account, and has no password until they register
        // through POST /api/guardian/signup.
        password: {
            type: String,
            select: false
        },

        // True once the guardian has their own login. Lets the UI distinguish
        // "added by you" from "registered and able to sign in".
        isRegistered: {
            type: Boolean,
            default: false
        },

        relation: {
            type: String,
            required: true,
            trim: true
        },

        linkedUser: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            index: true
        }
    },

    {
        timestamps: true
    }
);

module.exports = mongoose.model("Guardian", guardianSchema);
