import type { PartyDto } from '@shared/partyDto';
import type { ProductDto } from '@shared/productDto';
import type { DemoStore } from '../store';

/** Seed-time lookups by exact name; a miss is a programming error in the seed. */
export function findProduct(store: DemoStore, name: string): ProductDto {
  for (const product of store.products.values()) {
    if (product.name === name) return product;
  }
  throw new Error(`Seed product not found: ${name}`);
}

export function findParty(store: DemoStore, name: string): PartyDto {
  for (const party of store.parties.values()) {
    if (party.company_name === name) return party;
  }
  throw new Error(`Seed party not found: ${name}`);
}
