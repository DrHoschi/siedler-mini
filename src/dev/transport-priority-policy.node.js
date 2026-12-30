import assert from 'node:assert/strict';
import { transportControl, transportQueue, recordTransportDispatch } from '../domain/transport-priority.js';
import { formatStableId } from '../world/stable-id.js';

const building = (id, type) => ({ id, identity: { definitionId: type }, lifecycle: { state: 'EXISTS' } });
const finished = { state: 'COMPLETED' };
for (const type of ['WOODCUTTER', 'QUARRY', 'FISHER', 'HUNTER', 'FORESTER', 'HOUSE_SMALL', 'HOUSE_MIDDLE']) {
  const b = building('site', type);
  assert.equal(transportControl(b)?.priority, 'HIGH');
  assert.equal(transportControl(b, finished)?.priority,
    ['FORESTER', 'HOUSE_SMALL', 'HOUSE_MIDDLE'].includes(type) ? undefined : 'NORMAL');
}
assert.equal(transportControl(building('hq', 'HQ')), null);

const jobId = n => formatStableId('transport-job', n);
const jobs = {}, claims = {}, demands = {}, reservations = [];
const buildings = { a: building('a', 'HOUSE_SMALL'), b: building('b', 'FISHER'), c: building('c', 'QUARRY') };
const snapshot = items => ({ snapshot: () => ({ items }) });
const owners = {
  domains: { jobs: snapshot(jobs), buildings: snapshot(buildings) },
  resourceDemands: { rawSnapshot: () => ({ items: demands }) }, resourceClaims: snapshot(claims),
  buildingStockTransportReservations: reservations, carrierBindings: [], transportExecutions: [],
};

function add(n, site, construction = false) {
  const id = jobId(n);
  jobs[id] = { id, status: 'PENDING', claimId: n, demandId: n };
  demands[n] = { metadata: { source: construction ? 'HOUSE_SMALL_CONSTRUCTION' : 'IM-36_SETTLED_OUTPUT_HQ_DELIVERY' } };
  reservations.push({ state: 'ACTIVE', jobId: id, sourceBuildingId: construction ? 'hq' : site, targetBuildingId: construction ? site : 'hq' });
}
const order = rows => rows.map(row => row.sequence);
const queue = () => transportQueue(owners);
add(10, 'b');
add(2, 'c');
add(11, 'a', true);
assert.deepEqual(order(queue().waiting), [11, 2, 10]);
buildings.a.transportPriority = 'LOW';
buildings.b.transportPriority = 'HIGH';
assert.deepEqual(order(queue().waiting), [10, 2, 11]);

// A binding alone is sufficient to stop re-assignment. Duplicate or missing
// reservations and cancellations do not move a waiting order forward.
owners.carrierBindings.push({ jobId: jobId(10) });
owners.transportExecutions.push({ jobId: jobId(11) });
add(12, 'b');
reservations.push({ ...reservations.at(-1) });
add(13, 'b');
reservations.pop();
add(14, 'b');
jobs[jobId(14)].status = 'RELEASED';
assert.deepEqual(order(queue().active), [10, 11]);
assert.equal(queue().waiting[0].overtakes, 2);
add(15, 'b');
add(16, 'b');
const { waiting } = queue();
assert.deepEqual(order(waiting), [15, 16, 2]);
recordTransportDispatch(waiting, waiting.shift());
assert.deepEqual(order(waiting), [2, 16]);
assert.deepEqual(order(queue().waiting), [15, 16, 2], 'projection never mutates authoritative state');
jobs[jobId(15)].status = 'RELEASED';
claims[15] = { state: 'CONSUMED' };
assert.deepEqual(order(queue().waiting), [2, 16]);
console.log('Transport controls, job eligibility, priorities, ties and protection passed.');
