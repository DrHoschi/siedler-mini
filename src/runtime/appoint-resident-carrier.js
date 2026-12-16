import { assignProfession, isNewcomer } from './resident-profession.js';

// Preserve the original one-way appointment command for existing player integrations.
export function canAppointCarrier(owners, personId) {
  const person = owners.domains.units.get(personId);
  return isNewcomer(person) && !person.carrier
    && owners.workforceProfiles.some(row => row.personId === personId && row.specialization === 'GENERAL_RESIDENT')
    && owners.workforceAssignments.some(row => row.personId === personId && row.availability === 'FREE');
}

export function appointResidentCarrier(composition, personId) {
  return canAppointCarrier(composition.authoritative, personId)
    ? assignProfession(composition, personId, 'CARRIER').composition : composition;
}
