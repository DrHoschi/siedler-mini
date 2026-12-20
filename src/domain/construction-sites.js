import { EXTRACTION_SITES } from './extraction-sites.js';
import { FORESTER } from './forester.js';
import { RESIDENTIAL_SITES } from './residential-sites.js';

// Construction, material delivery and continuing an in-flight delivery must
// recognize the same building definitions and their exact demand sources.
export const WORKPLACES = Object.freeze({
  ...EXTRACTION_SITES,
  [FORESTER.building]: FORESTER,
});
export const CONSTRUCTION_SITES = Object.freeze({
  ...WORKPLACES,
  ...RESIDENTIAL_SITES,
});

const byDemandSource = new Map(Object.entries(CONSTRUCTION_SITES)
  .map(([definitionId, site]) => [site.construction, definitionId]));

export function constructionDefinitionFor(source) {
  return byDemandSource.get(source);
}
