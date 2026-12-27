import { validateDeviceProfileV2 } from "../contracts/device-profile-v2.js";

function deepFreeze(value) {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

function normalizeIdentityValue(value) {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Build an immutable, evidence-validated registry of device documentation profiles.
 * A match is only an exact match against reported metadata; it does not authenticate
 * the physical device or establish interoperability for an untested export.
 */
export function createDeviceProfileRegistry(profiles) {
  if (!Array.isArray(profiles)) throw new TypeError("profiles must be an array");
  const records = profiles.map((profile) => {
    validateDeviceProfileV2(profile);
    return deepFreeze(structuredClone(profile));
  });
  const byId = new Map();
  for (const profile of records) {
    if (byId.has(profile.profile_id)) {
      throw new RangeError(`Duplicate device profile_id: ${profile.profile_id}`);
    }
    byId.set(profile.profile_id, profile);
  }

  function resolve({ manufacturer, model, softwareVersion } = {}) {
    const reportedManufacturer = normalizeIdentityValue(manufacturer);
    const reportedModel = normalizeIdentityValue(model);
    const reportedSoftwareVersion = normalizeIdentityValue(softwareVersion);
    if (!reportedManufacturer || !reportedModel || !reportedSoftwareVersion) {
      return Object.freeze({ status: "INSUFFICIENT_IDENTITY", profile_ids: [] });
    }

    const matches = records.filter((profile) => {
      const identity = profile.identity;
      return identity.manufacturer.status === "PRESENT"
        && identity.model_names.status === "PRESENT"
        && identity.software_version.status === "PRESENT"
        && identity.manufacturer.value === reportedManufacturer
        && identity.model_names.value.includes(reportedModel)
        && identity.software_version.value === reportedSoftwareVersion;
    });

    if (matches.length === 0) return Object.freeze({ status: "NO_EXACT_PROFILE_MATCH", profile_ids: [] });
    if (matches.length > 1) {
      return Object.freeze({
        status: "AMBIGUOUS_PROFILE_MATCH",
        profile_ids: Object.freeze(matches.map((profile) => profile.profile_id).sort()),
      });
    }
    return Object.freeze({
      status: "DOCUMENTED_PROFILE_MATCH",
      profile_id: matches[0].profile_id,
      match_basis: "exact_reported_manufacturer_model_software_version",
      identity_authenticity: "NOT_VERIFIED",
      device_compatibility: "NOT_ESTABLISHED",
    });
  }

  return Object.freeze({
    getById(profileId) {
      return byId.get(profileId) ?? null;
    },
    list() {
      return Object.freeze([...byId.values()]);
    },
    resolve,
  });
}
