// ==========================================
// Guardian Constants
// ==========================================

// A guardian circle is meant to be small and trusted.
const MAX_GUARDIANS = 5;

// Allowed relationship values. Validated in the validator layer rather than
// as a schema enum, so guardians already stored with other values keep
// working and can still be updated.
const RELATIONS = [
    "Mother",
    "Father",
    "Sister",
    "Brother",
    "Daughter",
    "Son",
    "Spouse",
    "Partner",
    "Friend",
    "Relative",
    "Colleague",
    "Neighbour",
    "Other"
];

module.exports = {
    MAX_GUARDIANS,
    RELATIONS
};
