/**
 * Beside the sign-in form while the client finder is on: what the visitor saw
 * on its home page, not AI Autopilot and the networks the old product writes
 * for. Loaded on its own, so the sign-in page does not wait for these styles.
 */
import { Answers, Finds } from '../Site/finderExample';
import '../Finder/finder.css';
import '../Site/finderSite.css';

export default function FinderAside({ back }: { back: boolean }) {
  return (
    <div className="fd au-finder-aside">
      <p className="au-finder-say">{back ? 'See who was found, which emails went out and who answered.' : 'We find the businesses that need what you sell, and write to them once you say yes.'}</p>
      {back ? <Answers /> : <Finds />}
      <p className="fs-made-up">An example. These businesses and figures are made up.</p>
    </div>
  );
}
