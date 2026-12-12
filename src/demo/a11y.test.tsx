import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../renderer/App';
import { axeFindings } from '../renderer/test/axe';
import { seededIdGenerator } from './ids';
import { installDemoApi } from './mockApi';

/**
 * Automated accessibility check (axe-core) of every sidebar screen of the
 * real App, running on the in-memory demo data so each screen has content.
 */
const SCREENS = [
  'Dashboard',
  'Invoices',
  'Purchase Bills',
  'GST Returns',
  'Orders',
  'Delivery Challans',
  'Receipts',
  'Payments',
  'Customers / Vendors',
  'Products / Services',
  'Manufacturing (BOM)',
  'Cash Book',
  'Party Aging Matrix',
  'Cost Centres',
  'Settings',
  'Manage Stock',
] as const;

beforeEach(() => {
  window.localStorage.clear();
  installDemoApi({ ids: seededIdGenerator(4242) });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('accessibility (axe) of every screen', () => {
  it('finds no axe violations on any sidebar screen', async () => {
    const user = userEvent.setup();
    render(<App />);
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    const failures: Record<string, unknown> = {};
    for (const label of SCREENS) {
      await user.click(within(nav).getByRole('button', { name: label }));
      await waitFor(() => expect(document.querySelector('.animate-spin')).toBeNull(), {
        timeout: 8000,
      });
      const findings = await axeFindings();
      if (findings.length) failures[label] = findings;
    }
    expect(failures).toEqual({});
  }, 180000);
});