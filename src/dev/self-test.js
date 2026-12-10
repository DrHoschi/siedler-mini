import { EventBus } from '../runtime/event-bus.js';
import { Scheduler } from '../runtime/scheduler.js';
import { Store } from '../runtime/store.js';

export function runFoundationSelfTest(config) {
  const results = [];
  const check = (name, fn) => {
    try { results.push({ name, pass: !!fn() }); }
    catch (error) { results.push({ name, pass: false, error: String(error?.message || error) }); }
  };

  check('event-bus-on-off', () => {
    const bus = new EventBus();
    let n = 0;
    const off = bus.on('x', () => n++);
    bus.emit('x'); off(); bus.emit('x');
    return n === 1 && bus.listenerCount('x') === 0;
  });

  check('store-snapshot-detached', () => {
    const store = new Store('test', { nested: { value: 1 } });
    const snap = store.snapshot();
    store.update(draft => { draft.nested.value = 2; });
    return snap.nested.value === 1 && Object.isFrozen(snap) && Object.isFrozen(snap.nested);
  });

  check('mutable-snapshot-values-remain-detached', () => {
    const store = new Store('dates', { when: new Date(0) });
    store.snapshot().when.setTime(1);
    return store.snapshot().when.getTime() === 0;
  });

  check('scheduler-phase-order-and-unique-id', () => {
    const scheduler = new Scheduler({ phases: config.simulation.phases, stepMs: config.simulation.fixedStepMs });
    const order = [];
    scheduler.register({ id:'a', phase:'input', tick:() => order.push('input') });
    scheduler.register({ id:'b', phase:'events', tick:() => order.push('events') });
    let duplicateRejected = false;
    try { scheduler.register({ id:'a', phase:'world', tick:() => {} }); } catch { duplicateRejected = true; }
    const completed = scheduler.step();
    return duplicateRejected && order.join(',') === 'input,events' && scheduler.systemCount() === 2
      && completed.stepIndex === 1 && scheduler.completedStepIndex === 1;
  });

  check('scheduler-completed-step-fail-closed', () => {
    const scheduler = new Scheduler({ phases: ['work'], stepMs: 100 });
    let notifications = 0;
    scheduler.onCompletedStep(() => { notifications += 1; });
    scheduler.register({ id: 'fail', phase: 'work', tick: () => { throw new Error('tick failed'); } });
    try { scheduler.step(); } catch {}
    return scheduler.completedStepIndex === 0 && notifications === 0;
  });

  const pass = results.every(r => r.pass);
  return Object.freeze({ pass, results: Object.freeze(results.map(Object.freeze)) });
}
