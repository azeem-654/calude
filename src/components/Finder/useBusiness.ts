/** Which business workspace the screen is about, from the one reading the app already has. */
import { useEffect, useState } from 'react';
import { watchPulse, type Pulse } from '../../services/autopilotPulse';
import { useCurrentProject } from '../../services/currentProject';

export function useBusiness() {
  const [pulse, setPulse] = useState<Pulse | null>(null);
  useEffect(() => watchPulse(setPulse), []);
  const project = useCurrentProject(pulse?.projects ?? []);
  return { pulse, project, state: !pulse || pulse.state === 'loading' ? 'loading' as const : pulse.state };
}
