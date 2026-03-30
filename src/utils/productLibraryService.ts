import { Product, ProductCapability, ProductIntegration } from '@/types';
import { ProductCapabilityEntry, IntegrationEntry } from '@/data/prmReferenceData';
import { db } from '@/utils/dataLayer';
import { PRM_PRODUCT_CATALOG, PRM_INTEGRATION_REGISTRY } from '@/data/prmReferenceData';

// Cache variables
let catalogCache: ProductCapabilityEntry[] | null = null;
let integrationCache: IntegrationEntry[] | null = null;

/**
 * Get product catalog from database, with in-memory cache.
 * Transforms Product records into ProductCapabilityEntry format.
 */
export async function getCachedProductCatalog(): Promise<ProductCapabilityEntry[]> {
  if (catalogCache) return catalogCache;

  const products = await db.products.toArray();
  catalogCache = products
    .filter((p: Product) => p.capabilities && p.capabilities.length > 0)
    .map((p: Product) => ({
      productId: p.productId,
      productName: p.name,
      scopingDays: p.scopingDaysRange || '',
      scopingCost: p.scopingCostRange || '',
      scopeDocument: p.scopeDocId || null,
      capabilities: (p.capabilities || []).map((c: ProductCapability) => ({
        level1: c.level1,
        level2: c.level2,
        coverage: c.coverage,
        notes: c.notes,
      })),
    }));

  return catalogCache;
}

/**
 * Get integration registry from database, with in-memory cache.
 * Aggregates integrations across all products into IntegrationEntry format.
 */
export async function getCachedIntegrationRegistry(): Promise<IntegrationEntry[]> {
  if (integrationCache) return integrationCache;

  const products = await db.products.toArray();
  const intMap = new Map<string, IntegrationEntry>();

  products.forEach((p: Product) => {
    (p.integrations || []).forEach((integ: ProductIntegration) => {
      if (!intMap.has(integ.integrationId)) {
        intMap.set(integ.integrationId, {
          intCode: integ.integrationId,
          productName: integ.integrationName,
          scopingDays: integ.scopingDays || 'TBD',
          capabilityAreas: [],
          thirdPartyAliases: [],
        });
      }
    });
  });

  integrationCache = Array.from(intMap.values());
  return integrationCache;
}

/**
 * Invalidate both caches.
 * Call after any product update to ensure fresh data on next access.
 */
export function invalidateProductCatalogCache(): void {
  catalogCache = null;
  integrationCache = null;
}

/**
 * Update a single product in IndexedDB.
 * Automatically invalidates caches and sets lastLibraryUpdate timestamp.
 */
export async function updateProduct(product: Product): Promise<void> {
  await db.products.put({
    ...product,
    lastLibraryUpdate: new Date().toISOString(),
  });
  invalidateProductCatalogCache();
}

/**
 * One-time migration: merge PRM_PRODUCT_CATALOG data into Product records.
 * Only sets fields that are empty/undefined to preserve existing data.
 * Also migrates integration data from PRM_INTEGRATION_REGISTRY for integration products.
 */
export async function migrateFromPRMCatalog(): Promise<{ migrated: number; skipped: number }> {
  const products = await db.products.toArray();
  let migrated = 0;
  let skipped = 0;

  // Migrate product catalog data
  for (const prmEntry of PRM_PRODUCT_CATALOG) {
    const product = products.find((p: Product) => p.productId === prmEntry.productId);
    if (!product) {
      skipped++;
      continue;
    }

    // Only set fields that are empty/undefined
    const updates: Partial<Product> = {};
    let needsUpdate = false;

    if (!product.capabilities || product.capabilities.length === 0) {
      updates.capabilities = prmEntry.capabilities.map((c) => ({
        level1: c.level1,
        level2: c.level2,
        coverage: c.coverage,
        notes: c.notes,
      }));
      needsUpdate = true;
    }

    if (!product.scopingDaysRange && prmEntry.scopingDays) {
      updates.scopingDaysRange = prmEntry.scopingDays;
      needsUpdate = true;
    }

    if (!product.scopingCostRange && prmEntry.scopingCost) {
      updates.scopingCostRange = prmEntry.scopingCost;
      needsUpdate = true;
    }

    if (!product.displayDescription && product.description) {
      updates.displayDescription = product.description;
      needsUpdate = true;
    }

    if (needsUpdate) {
      await db.products.update(product.id, {
        ...updates,
        lastLibraryUpdate: new Date().toISOString(),
      });
      migrated++;
    } else {
      skipped++;
    }
  }

  // Migrate integration data from PRM_INTEGRATION_REGISTRY
  // For integration products (family === 'integrations'), set their integrations field
  for (const intEntry of PRM_INTEGRATION_REGISTRY) {
    // Find integration products by matching names or codes
    const intProduct = products.find(
      (p: Product) =>
        p.productId === intEntry.intCode ||
        p.name
          .toLowerCase()
          .includes(
            intEntry.productName
              .toLowerCase()
              .split(' - ')
              .pop()
              ?.trim()
              .toLowerCase() || ''
          )
    );
    if (intProduct && (!intProduct.integrations || intProduct.integrations.length === 0)) {
      await db.products.update(intProduct.id, {
        integrations: [
          {
            integrationId: intEntry.intCode,
            integrationName: intEntry.productName,
            direction: 'two-way' as const,
            scopingDays: intEntry.scopingDays,
          },
        ],
        scopingDaysRange: intEntry.scopingDays,
        lastLibraryUpdate: new Date().toISOString(),
      });
    }
  }

  invalidateProductCatalogCache();
  return { migrated, skipped };
}
