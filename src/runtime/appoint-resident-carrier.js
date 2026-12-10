import { PersonWorkforceProfileContract } from '../domain/person-workforce-profile-contract.js';
import { CarrierContract } from '../transport/carrier-contract.js';
import { NEW_GAME_ECONOMY_BASELINE } from './new-game-economy-composition.js';
import { withUpdatedOwners } from './update-authoritative-owners.js';

export function canAppointCarrier(owners, personId) {
  const person = owners.domains.units.get(personId);
  return person?.residentOrigin === 'FIRST_ARRIVAL' && !person.carrier
    && owners.workforceProfiles.some(row => row.personId === personId && row.specialization === 'GENERAL_RESIDENT')
    && owners.workforceAssignments.some(row => row.personId === personId && row.availability === 'FREE');
}

export function appointResidentCarrier(composition, personId) {
  const owners = composition.authoritative;
  if (!canAppointCarrier(owners, personId)) return composition;
  const person = owners.domains.units.get(personId);
  const cellId = owners.map.cellIdAt(Math.floor(person.position.x), Math.floor(person.position.y));
  const carrier = CarrierContract.define({ unitId: personId, state: 'AVAILABLE',
    capacity: NEW_GAME_ECONOMY_BASELINE.carrierCapacity, location: { kind: 'cell', refId: cellId } });
  const profile = PersonWorkforceProfileContract.define({
    personId, specialization: 'CARRIER', capabilities: ['CAN_MOVE', 'CAN_SIMPLE_TRANSPORT'],
  });
  const authoritative = withUpdatedOwners(owners, {
    workforceProfiles: Object.freeze(owners.workforceProfiles.map(row => row.personId === personId ? profile : row)),
  });
  owners.domains.units.update(personId, draft => { draft.carrier = carrier; });
  return Object.freeze({ ...composition, authoritative });
}
