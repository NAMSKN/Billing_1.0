import {
  LayoutDashboard,
  Users,
  FileText,
  Settings as SettingsIcon,
  Moon,
  Sun,
  Package,
  Boxes,
  Truck,
  ClipboardList,
  ArrowDownToLine,
  ArrowUpFromLine,
  FileSpreadsheet,
  Factory,
  Wallet,
  CalendarClock,
  Layers,
  ShoppingBag,
  Lock,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { cn } from './lib/cn';
import { useTheme } from './lib/theme';
import { ToastProvider } from './components/Toast';
import { LekkaMark } from './components/LekkaMark';
import { AppLockGate, useAppLock } from './components/AppLockGate';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ConfirmProvider } from './components/ConfirmDialog';
import { Dashboard } from './screens/Dashboard';
import { Parties } from './screens/Parties';
import { Products } from './screens/Products';
import { ManageStock } from './screens/ManageStock';
import { InvoiceHistory } from './screens/InvoiceHistory';
import { InvoiceEditor } from './screens/InvoiceEditor';
import { ChallanHistory } from './screens/ChallanHistory';
import { ChallanEditor } from './screens/ChallanEditor';
import { OrderHistory } from './screens/OrderHistory';
import { OrderEditor } from './screens/OrderEditor';
import type { OrderType } from '@shared/domain/order';
import { InvoiceKind } from '@shared/domain/enums';
import { PaymentHistory } from './screens/PaymentHistory';
import { PaymentEditor } from './screens/PaymentEditor';
import { VoucherDirection } from '@shared/domain/payment';
import { Settings } from './screens/Settings';
import { GSTReturns } from './screens/GSTReturns';
import { Manufacturing } from './screens/Manufacturing';
import { CashBookScreen } from './screens/CashBook';
import { PartyOutstandingReportScreen } from './screens/PartyOutstandingReport';
import { CostCentresScreen } from './screens/CostCentres';
import { PurchaseBillsScreen } from './screens/PurchaseBillsScreen';

/**
 * App shell: fixed sidebar navigation + routed content. A tiny in-memory router
 * keeps things simple for a single-window desktop app (no URL routing needed).
 */

export type Route =
  | { name: 'dashboard' }
  | { name: 'customers' }
  | { name: 'products' }
  | { name: 'manufacturing' }
  | { name: 'cashbook' }
  | { name: 'aging' }
  | { name: 'costcentres' }
  | { name: 'stock' }
  | { name: 'history' }
  | { name: 'purchases' }
  | { name: 'gst' }
  | { name: 'invoice'; id: string; kind?: InvoiceKind }
  | { name: 'challans' }
  | { name: 'challan'; id: string }
  | { name: 'orders' }
  | { name: 'order'; id: string; orderType?: OrderType }
  | { name: 'receipts' }
  | { name: 'payments' }
  | { name: 'voucher'; id: string; direction?: VoucherDirection }
  | { name: 'settings' };

type NavItem = { name: Route['name']; label: string; icon: typeof LayoutDashboard };

const BASE_NAV: NavItem[] = [
  { name: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { name: 'history', label: 'Invoices', icon: FileText },
  { name: 'purchases', label: 'Purchase Bills', icon: ShoppingBag },
  { name: 'gst', label: 'GST Returns', icon: FileSpreadsheet },
  { name: 'orders', label: 'Orders', icon: ClipboardList },
  { name: 'challans', label: 'Delivery Challans', icon: Truck },
  { name: 'receipts', label: 'Receipts', icon: ArrowDownToLine },
  { name: 'payments', label: 'Payments', icon: ArrowUpFromLine },
  { name: 'customers', label: 'Customers / Vendors', icon: Users },
  { name: 'products', label: 'Products / Services', icon: Package },
  { name: 'manufacturing', label: 'Manufacturing (BOM)', icon: Factory },
  { name: 'cashbook', label: 'Cash Book', icon: Wallet },
  { name: 'aging', label: 'Party Aging Matrix', icon: CalendarClock },
  { name: 'costcentres', label: 'Cost Centres', icon: Layers },
  { name: 'settings', label: 'Settings', icon: SettingsIcon },
];
const STOCK_NAV: NavItem = { name: 'stock', label: 'Manage Stock', icon: Boxes };

export function App() {
  return (
    <ErrorBoundary scope="The app">
      <ToastProvider>
        <ConfirmProvider>
          <AppLockGate>
            <Shell />
          </AppLockGate>
        </ConfirmProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}

/** Stable key per screen so the boundary resets when the user navigates. */
function routeKey(route: Route): string {
  return 'id' in route ? `${route.name}:${route.id}` : route.name;
}

function Shell() {
  const { dark, toggle } = useTheme();
  const appLock = useAppLock();
  const [route, setRoute] = useState<Route>({ name: 'dashboard' });
  const [inventoryOn, setInventoryOn] = useState(false);

  // Inventory nav item appears only when the feature is toggled on. The switch
  // lives in Settings, so re-read it on start and when entering/leaving Settings
  // rather than on every navigation.
  const onSettings = route.name === 'settings';
  useEffect(() => {
    let active = true;
    void window.api.inventory.get().then((r) => {
      if (active && r.ok) setInventoryOn(Boolean(r.data));
    });
    return () => {
      active = false;
    };
  }, [onSettings]);

  // Insert Manage Stock right after Products (index of 'products' + 1).
  const nav: NavItem[] = inventoryOn
    ? (() => {
        const i = BASE_NAV.findIndex((n) => n.name === 'products');
        return [...BASE_NAV.slice(0, i + 1), STOCK_NAV, ...BASE_NAV.slice(i + 1)];
      })()
    : BASE_NAV;

  return (
    <div className="app-floor flex h-full bg-background">
      {/* Sidebar */}
      {/* `dark` scopes the dark tokens to the sidebar so it stays dark in light mode. */}
      <aside className="dark flex w-60 shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-foreground">
        <div className="q-brand" role="img" aria-label="Lekka. Keep your lekka right.">
          <LekkaMark className="q-brand-mark" />
          <div className="min-w-0">
            <p className="q-brand-name">
              Lekka{' '}
              <span className="q-brand-kn" lang="kn">
                ಲೆಕ್ಕ
              </span>
            </p>
            <p className="q-brand-tag">Keep your lekka right.</p>
          </div>
        </div>

        <nav aria-label="Main" className="mt-4 flex flex-1 flex-col gap-0.5 overflow-y-auto px-3">
          {nav.map((item) => {
            const active =
              route.name === item.name ||
              (item.name === 'history' && route.name === 'invoice') ||
              (item.name === 'challans' && route.name === 'challan') ||
              (item.name === 'orders' && route.name === 'order') ||
              (item.name === 'receipts' &&
                route.name === 'voucher' &&
                route.direction === VoucherDirection.RECEIPT) ||
              (item.name === 'payments' &&
                route.name === 'voucher' &&
                route.direction === VoucherDirection.PAYMENT);
            const Icon = item.icon;
            return (
              <button
                key={item.name}
                aria-current={active ? 'page' : undefined}
                onClick={() => setRoute({ name: item.name } as Route)}
                className={cn(
                  'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                  active
                    ? 'bg-accent/12 text-accent'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-border p-3">
          {appLock.enabled && (
            <button
              onClick={() => void appLock.lock()}
              title="Lock the app now. Unsaved changes stay on screen behind the lock."
              className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Lock className="h-4 w-4" aria-hidden="true" />
              Lock now
            </button>
          )}
          <button
            onClick={toggle}
            className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            {dark ? 'Light mode' : 'Dark mode'}
          </button>
        </div>
      </aside>

      {/* Content */}
      <main className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-6xl px-8 py-8">
          <ErrorBoundary key={routeKey(route)}>
            {route.name === 'dashboard' && <Dashboard onNavigate={setRoute} />}
            {route.name === 'customers' && <Parties />}
            {route.name === 'products' && <Products />}
            {route.name === 'manufacturing' && <Manufacturing />}
            {route.name === 'cashbook' && <CashBookScreen />}
            {route.name === 'aging' && <PartyOutstandingReportScreen />}
            {route.name === 'costcentres' && <CostCentresScreen />}
            {route.name === 'stock' && <ManageStock />}
            {route.name === 'history' && (
              <InvoiceHistory
                onOpen={(id) => setRoute({ name: 'invoice', id })}
                onNew={(kind) => setRoute({ name: 'invoice', id: 'new', kind })}
              />
            )}
            {route.name === 'purchases' && (
              <PurchaseBillsScreen
                onOpenPurchase={(id) =>
                  setRoute({ name: 'invoice', id, kind: InvoiceKind.PURCHASE })
                }
                onNewPurchase={() =>
                  setRoute({ name: 'invoice', id: 'new', kind: InvoiceKind.PURCHASE })
                }
              />
            )}
            {route.name === 'gst' && <GSTReturns />}
            {route.name === 'invoice' && (
              <InvoiceEditor
                invoiceId={route.id}
                newKind={route.kind}
                onDone={() => setRoute({ name: 'history' })}
              />
            )}
            {route.name === 'challans' && (
              <ChallanHistory
                onOpen={(id) => setRoute({ name: 'challan', id })}
                onNew={() => setRoute({ name: 'challan', id: 'new' })}
              />
            )}
            {route.name === 'challan' && (
              <ChallanEditor challanId={route.id} onDone={() => setRoute({ name: 'challans' })} />
            )}
            {route.name === 'orders' && (
              <OrderHistory
                onOpen={(id) => setRoute({ name: 'order', id })}
                onNew={(orderType) => setRoute({ name: 'order', id: 'new', orderType })}
                onOpenInvoice={(id) => setRoute({ name: 'invoice', id })}
              />
            )}
            {route.name === 'order' && (
              <OrderEditor
                orderId={route.id}
                orderType={route.orderType}
                onDone={() => setRoute({ name: 'orders' })}
                onOpenInvoice={(id) => setRoute({ name: 'invoice', id })}
              />
            )}
            {route.name === 'receipts' && (
              <PaymentHistory
                direction={VoucherDirection.RECEIPT}
                onOpen={(id) =>
                  setRoute({ name: 'voucher', id, direction: VoucherDirection.RECEIPT })
                }
                onNew={(direction) => setRoute({ name: 'voucher', id: 'new', direction })}
              />
            )}
            {route.name === 'payments' && (
              <PaymentHistory
                direction={VoucherDirection.PAYMENT}
                onOpen={(id) =>
                  setRoute({ name: 'voucher', id, direction: VoucherDirection.PAYMENT })
                }
                onNew={(direction) => setRoute({ name: 'voucher', id: 'new', direction })}
              />
            )}
            {route.name === 'voucher' && (
              <PaymentEditor
                paymentId={route.id}
                direction={route.direction}
                onDone={() =>
                  setRoute({
                    name: route.direction === VoucherDirection.PAYMENT ? 'payments' : 'receipts',
                  } as Route)
                }
              />
            )}
            {route.name === 'settings' && <Settings />}
          </ErrorBoundary>
        </div>
      </main>
    </div>
  );
}
