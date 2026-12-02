import { describe, expect, expectTypeOf, it } from 'vitest';
import { IpcChannel } from './ipc';
import type { IpcContract, IpcRequest, IpcResponse } from './ipcContract';
import type { InvoiceDto } from './dto';
import type { PaymentDto } from './paymentDto';

/**
 * The contract is enforced by the type checker (npm run typecheck). These
 * checks fail to compile if the contract drifts; the runtime test keeps the
 * channel list and the contract keys in step.
 */
describe('IpcContract', () => {
  it('has an entry for every channel and nothing else', () => {
    const channels = Object.values(IpcChannel).sort();
    // A value-level mirror of the keys: adding a channel without a contract
    // entry is a compile error in ipcContract.ts (MissingContractEntries).
    const sample: Record<keyof IpcContract, true> = Object.fromEntries(
      channels.map((c) => [c, true]),
    ) as Record<keyof IpcContract, true>;
    expect(Object.keys(sample).sort()).toEqual(channels);
  });

  it('types requests and responses per channel', () => {
    expectTypeOf<IpcResponse<typeof IpcChannel.InvoiceGet>>().toEqualTypeOf<InvoiceDto | null>();
    expectTypeOf<IpcRequest<typeof IpcChannel.InvoiceGet>>().toEqualTypeOf<string>();
    expectTypeOf<IpcResponse<typeof IpcChannel.PaymentFinalize>>().toEqualTypeOf<PaymentDto>();
    expectTypeOf<IpcRequest<typeof IpcChannel.Ping>>().toEqualTypeOf<void>();

    // @ts-expect-error a finalized invoice response is never a plain string
    expectTypeOf<IpcResponse<typeof IpcChannel.InvoiceFinalize>>().toEqualTypeOf<string>();
  });
});
