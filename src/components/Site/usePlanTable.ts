import { useEffect, useState } from 'react';
import { DEFAULT_TABLE, fetchPlans, type PlanTable } from '../../services/allowances';

/** The packages, as the server holds them once it has answered. In a file of its own: the client finder's prices must not bring the old site's styles. */
export function usePlanTable(): PlanTable {
  const [table, setTable] = useState<PlanTable>(DEFAULT_TABLE);
  useEffect(() => { void fetchPlans().then(t => { if (t) setTable(t); }); }, []);
  return table;
}
