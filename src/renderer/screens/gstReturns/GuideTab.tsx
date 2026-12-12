import { AlertTriangle, FileCheck, HelpCircle } from 'lucide-react';
import { Card } from '../../components/ui';

export function GuideTab() {
  return (
    <Card className="p-6 space-y-4 text-xs">
      <div className="flex items-center gap-2 text-base font-semibold text-foreground">
        <HelpCircle className="h-5 w-5 text-accent" />
        <h3>Monthly GST Return Filing Checklist & Deadlines</h3>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="p-4 rounded-lg border border-border bg-muted/20 space-y-2">
          <div className="font-semibold text-foreground flex items-center gap-1.5 text-sm">
            <FileCheck className="h-4 w-4 text-accent" />
            <span>Step 1: File GSTR-1 (By 11th of every month)</span>
          </div>
          <p className="text-muted-foreground leading-relaxed">
            Report outward sales to clients. Export the GSTR-1 JSON from the GSTR-1 tab above, log
            into <strong>gst.gov.in</strong>, navigate to{' '}
            <em>Returns &gt; GSTR-1 &gt; Prepare Offline</em>, upload the JSON, review the summary,
            and sign with DSC/EVC.
          </p>
        </div>

        <div className="p-4 rounded-lg border border-border bg-muted/20 space-y-2">
          <div className="font-semibold text-foreground flex items-center gap-1.5 text-sm">
            <FileCheck className="h-4 w-4 text-accent" />
            <span>Step 2: Reconcile GSTR-2B (Between 12th–14th)</span>
          </div>
          <p className="text-muted-foreground leading-relaxed">
            Download GSTR-2B JSON from the GST portal and upload it into the GSTR-2B tab here.
            Review any suppliers who have not yet filed their returns before paying their balances.
          </p>
        </div>

        <div className="p-4 rounded-lg border border-border bg-muted/20 space-y-2">
          <div className="font-semibold text-foreground flex items-center gap-1.5 text-sm">
            <FileCheck className="h-4 w-4 text-accent" />
            <span>Step 3: File GSTR-3B (By 20th of every month)</span>
          </div>
          <p className="text-muted-foreground leading-relaxed">
            Compare output tax liability against eligible Input Tax Credit (ITC). Pay the net tax
            due via challan (Net Banking/NEFT) and submit Form GSTR-3B.
          </p>
        </div>

        <div className="p-4 rounded-lg border border-border bg-muted/20 space-y-2">
          <div className="font-semibold text-foreground flex items-center gap-1.5 text-sm">
            <AlertTriangle className="h-4 w-4 text-amber-500" />
            <span>Late Fee Penalties</span>
          </div>
          <p className="text-muted-foreground leading-relaxed">
            ₹50 per day (₹20 per day for NIL returns) for delayed filing of GSTR-1 or GSTR-3B,
            capped as per the CGST Amendment Act. Always file on or before the due date.
          </p>
        </div>
      </div>
    </Card>
  );
}
