/**
 * A quotation's price: supply and erection with their own tax lines, the
 * total, and the payment milestones. Shared by Quotations (the business)
 * and the client's quote page, so both read the same figures the same way.
 * It takes the client figures only — never cost or margin.
 */
import type React from 'react';
import { pkr } from '../../../worker/src/lib/estimating';
import type { ClientFigures } from '../../../worker/src/lib/construction';

const LINE = '#e6e9f0', MUTED = '#64748b';

export default function Figures({ figures: f }: { figures: ClientFigures }) {
  const cell: React.CSSProperties = { padding: '6px 8px', borderBottom: `1px solid ${LINE}`, fontSize: 12.5, textAlign: 'left' };
  const num: React.CSSProperties = { ...cell, textAlign: 'right', whiteSpace: 'nowrap' };
  const part = (p: 'supply' | 'service', name: string, sub: number, pct: number, tax: number, taxName: string) => {
    const ls = f.lines.filter(l => l.part === p);
    if (!ls.length) return null;
    return (
      <>
        <tr><th colSpan={3} style={{ ...cell, color: MUTED, fontSize: 12 }}>{name}</th></tr>
        {ls.map((l, i) => <tr key={`${p}${i}`}><td style={cell}>{l.item}</td><td style={num}>{l.qty.toLocaleString('en-US')} {l.unit}</td><td style={num}>{pkr(l.amount)}</td></tr>)}
        <tr><td style={{ ...cell, fontWeight: 700 }}>Subtotal</td><td style={cell} /><td style={{ ...num, fontWeight: 700 }}>{pkr(sub)}</td></tr>
        <tr><td style={{ ...cell, color: MUTED }}>{taxName} at {pct}%</td><td style={cell} /><td style={{ ...num, color: MUTED }}>{pkr(tax)}</td></tr>
      </>
    );
  };
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 420 }}>
          <tbody>
            {part('supply', 'Supply', f.supply, f.supplyTaxPct, f.supplyTax, 'Sales tax on goods')}
            {part('service', 'Erection and services', f.service, f.serviceTaxPct, f.serviceTax, `Sales tax on services${f.serviceProvince ? ` (${f.serviceProvince})` : ''}`)}
            <tr><td style={{ ...cell, fontWeight: 800, fontSize: 14 }}>Total including taxes</td><td style={cell} /><td style={{ ...num, fontWeight: 800, fontSize: 14 }}>{pkr(f.total)}</td></tr>
          </tbody>
        </table>
      </div>
      <div style={{ display: 'grid', gap: 4, fontSize: 12.5 }}>
        <strong>Payment milestones</strong>
        {f.milestones.map((m, i) => <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}><span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{m.label} ({m.pct}%)</span><span style={{ whiteSpace: 'nowrap' }}>{pkr(m.amount)}</span></div>)}
      </div>
    </div>
  );
}
