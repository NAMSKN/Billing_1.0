import { validateParty } from '@shared/domain/partyValidation';
import { isCustomerType, type PartyType } from '@shared/domain/party';
import type { CustomerDto } from '@shared/dto';
import type { PartyDto, PartyGroupDto } from '@shared/partyDto';
import type { RendererApi } from '../../preload';
import { assembleParty, blankPartyDto, customerFromParty, partyToDto } from '../partyModel';
import { DemoError, blockingIssues, ok, unavailable, wrap } from '../result';
import type { DemoStore } from '../store';

const byName = (a: PartyDto, b: PartyDto) =>
  a.company_name.localeCompare(b.company_name, 'en', { sensitivity: 'base' });

/**
 * Create or update a party with the same rules as the real party service:
 * validation, and a duplicate GSTIN check on create only.
 */
export function savePartyRecord(store: DemoStore, dto: PartyDto): PartyDto {
  const now = store.clock.now().toISOString();
  const existing = dto.id ? store.parties.get(dto.id) : undefined;
  const id = dto.id || store.newId();
  const party = assembleParty(dto, {
    id,
    is_active: existing ? dto.is_active : true,
    created_at: existing ? existing.created_at : now,
    updated_at: now,
  });

  const errors = validateParty(party);
  if (errors.length > 0) {
    throw new DemoError(
      'PARTY_INVALID',
      errors[0] ?? 'Please fix the highlighted fields.',
      blockingIssues(errors),
    );
  }
  if (!existing && party.gstin) {
    for (const other of store.parties.values()) {
      if (other.gstin === party.gstin && other.id !== id) {
        throw new DemoError(
          'PARTY_DUPLICATE',
          `A party with GSTIN '${party.gstin}' already exists.`,
        );
      }
    }
  }
  const saved = partyToDto(party);
  store.parties.set(id, saved);
  return saved;
}

export function createPartyGroup(store: DemoStore, name: string): PartyGroupDto {
  const clean = name.trim();
  if (!clean) throw new DemoError('HANDLER_ERROR', 'Group name is required.');
  for (const group of store.partyGroups.values()) {
    if (group.is_active && group.name.toLowerCase() === clean.toLowerCase()) {
      throw new DemoError('HANDLER_ERROR', `A group named '${clean}' already exists.`);
    }
  }
  const group: PartyGroupDto = { id: store.newId(), name: clean, is_active: true };
  store.partyGroups.set(group.id, group);
  return group;
}

function matchesRole(type: PartyType, role: 'ALL' | PartyType | undefined): boolean {
  return !role || role === 'ALL' || type === role;
}

export function partiesApi(store: DemoStore): RendererApi['parties'] {
  return {
    list: (payload) =>
      wrap(() => {
        const needle = (payload?.search ?? '').trim().toLowerCase();
        return [...store.parties.values()]
          .filter((p) => matchesRole(p.company_type, payload?.role))
          .filter((p) => payload?.includeArchived === true || p.is_active)
          .filter(
            (p) =>
              !needle ||
              [p.company_name, p.contact_person, p.contact_no, p.gstin].some((f) =>
                f.toLowerCase().includes(needle),
              ),
          )
          .sort(byName);
      }),
    get: (id) => wrap(() => store.parties.get(id) ?? null),
    save: (payload) => wrap(() => savePartyRecord(store, payload)),
    archive: (id) =>
      wrap(() => {
        const party = store.parties.get(id);
        if (!party || !party.is_active) return false;
        store.parties.set(id, { ...party, is_active: false });
        return true;
      }),
    groupList: () =>
      wrap(() =>
        [...store.partyGroups.values()]
          .filter((g) => g.is_active)
          .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' })),
      ),
    groupCreate: (name) => wrap(() => createPartyGroup(store, name)),
    importPreview: () => unavailable('Excel import is not available in the demo.'),
    importCommit: () => unavailable('Excel import is not available in the demo.'),
    export: (payload) =>
      Promise.resolve(ok(`Demo - not saved (parties_${payload.scope.toLowerCase()}.xlsx)`)),
  };
}

/** The invoice-facing customer view over customer-capable parties. */
export function customersApi(store: DemoStore): RendererApi['customers'] {
  const customerParties = (includeInactive: boolean): PartyDto[] =>
    [...store.parties.values()]
      .filter((p) => isCustomerType(p.company_type))
      .filter((p) => includeInactive || p.is_active)
      .sort(byName);

  return {
    list: (payload) =>
      wrap(() => customerParties(payload?.includeInactive === true).map(customerFromParty)),
    get: (id) =>
      wrap(() => {
        const party = store.parties.get(id);
        return party && isCustomerType(party.company_type) ? customerFromParty(party) : null;
      }),
    save: (payload) =>
      wrap((): CustomerDto => {
        const existing = payload.id ? store.parties.get(payload.id) : undefined;
        const base: PartyDto = existing ?? blankPartyDto(store.clock.now().toISOString());
        const saved = savePartyRecord(store, {
          ...base,
          id: existing ? existing.id : '',
          company_name: payload.name,
          gstin: payload.gstin,
          registration_type: payload.gstin.trim() ? 'REGULAR' : 'UNREGISTERED',
          contact_no: payload.phone,
          email: payload.email,
          billing_address: {
            ...base.billing_address,
            // The invoice view holds one composed line; keep the structured address of an
            // existing party and only take over the state the editor changed.
            address1: existing ? base.billing_address.address1 : payload.bill_to.line,
            state: payload.bill_to.state_name,
            state_code: payload.bill_to.state_code,
          },
        });
        return customerFromParty(saved);
      }),
    archive: (id) =>
      wrap(() => {
        const party = store.parties.get(id);
        if (party) store.parties.set(id, { ...party, is_active: false });
        return true;
      }),
  };
}
