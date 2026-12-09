// Some transport owners expose their current bindings through live getters.
export function withUpdatedOwners(owners, changes) {
  const descriptors = {
    ...Object.getOwnPropertyDescriptors(owners),
    ...Object.getOwnPropertyDescriptors(changes),
  };
  return Object.freeze(Object.defineProperties({}, descriptors));
}
