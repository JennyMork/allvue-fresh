// DEPRECATED: This file has been replaced by dataLayer.ts (IndexedDB + MongoDB sync)
// All exports now come from dataLayer.ts — this file is kept only as a redirect.
export {
  loadProducts,
  loadSOEs,
  loadSkills,
  saveSkill,
  deleteSkill,
  saveCustomSOE,
  loadCustomSOEsForUser,
  loadCustomSOEs,
  deleteCustomSOE,
  saveProjectToFirebase,
  loadProjectsForUser,
  loadAllProjectsAdmin,
  loadProjectsFromFirebase,
  deleteProjectFromFirebase,
  normalizeSOE,
  ProjectStorage
} from './dataLayer';
