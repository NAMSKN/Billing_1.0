import { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { ProductDto } from '@shared/productDto';
import { ItemType } from '@shared/domain/product';
import { unwrap } from '../../lib/api';
import { rupees } from '../../lib/format';
import { Modal } from '../../components/Modal';
import { Badge, Input } from '../../components/ui';

export function ProductPickerModal({
  serviceOnly,
  onClose,
  onPick,
}: {
  serviceOnly: boolean;
  onClose: () => void;
  onPick: (product: ProductDto) => void;
}) {
  const [products, setProducts] = useState<ProductDto[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void (async () => {
      try {
        setProducts(await unwrap<ProductDto[]>(window.api.products.sellable()));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const filtered = useMemo(() => {
    let list = products;
    if (serviceOnly) list = list.filter((p) => p.item_type === ItemType.SERVICE);
    const needle = query.trim().toLowerCase();
    if (!needle) return list;
    return list.filter(
      (p) =>
        p.name.toLowerCase().includes(needle) ||
        p.hsn_sac_code.toLowerCase().includes(needle) ||
        p.barcode_no.toLowerCase().includes(needle),
    );
  }, [products, query, serviceOnly]);

  return (
    <Modal open onClose={onClose} width="max-w-2xl" title="Select from Catalogue">
      <div className="relative mb-3">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="pl-9"
          placeholder="Search products, services, HSN/SAC…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {loading ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Loading…</p>
      ) : filtered.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">
          {serviceOnly ? 'No services found.' : 'No items found.'}
        </p>
      ) : (
        <ul className="max-h-96 divide-y divide-border overflow-y-auto rounded-md border border-border">
          {filtered.map((p) => (
            <li key={p.id}>
              <button
                onClick={() => onPick(p)}
                className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50"
              >
                <div className="flex-1">
                  <p className="text-sm font-medium">{p.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {p.item_type === ItemType.SERVICE ? 'Service' : 'Product'}
                    {p.hsn_sac_code ? ` · HSN/SAC ${p.hsn_sac_code}` : ''}
                    {p.unit_of_measurement ? ` · ${p.unit_of_measurement}` : ''}
                  </p>
                </div>
                <Badge tone="neutral">{p.tax_rate}%</Badge>
                <span className="w-24 text-right text-sm font-medium tabular-nums">
                  {rupees(p.sell_price)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
