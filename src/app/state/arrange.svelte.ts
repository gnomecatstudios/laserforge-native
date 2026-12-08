import type { ArrangeMode } from '../lib/arrange';
class Arrangement {
  open = $state(false);
  mode = $state<ArrangeMode>('automatic');
  nesting = $state(false);
  /** Counts openings: choosing Arrange again while its preview is on the canvas starts afresh. */
  session = $state(0);
  show(mode: ArrangeMode = 'automatic', nesting = false): void {
    this.mode = mode;
    this.nesting = nesting;
    this.session++;
    this.open = true;
  }
}
export const arrangement = new Arrangement();
