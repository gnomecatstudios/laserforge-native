<script lang="ts">
  /**
   * A NumberField for a machine speed stored in mm/min (jog and frame speeds). Shows mm/min, or
   * in/min when Preferences is set to imperial.
   */
  import NumberField from '$lib/ui/NumberField.svelte';
  import { preferences } from '../state/preferences.svelte';
  import { lengthStep, speedDecimals, speedFromUnit, speedToUnit, speedUnitLabel } from './units';

  interface Props {
    label: string;
    /** mm/min. */
    value: number;
    /** mm/min. */
    min?: number;
    /** mm/min. */
    max?: number;
    /** mm/min. */
    step?: number;
    disabled?: boolean;
    /** Called with mm/min. */
    onchange: (mmPerMin: number, live: boolean) => void;
    testid?: string;
    hint?: string;
  }

  let {
    label,
    value,
    min = 1,
    max = 60000,
    step = 100,
    disabled = false,
    onchange,
    testid,
    hint,
  }: Props = $props();

  const system = $derived(preferences.value.units);
</script>

<NumberField
  {label}
  {hint}
  {disabled}
  {testid}
  unit={speedUnitLabel('mm/min', system)}
  value={speedToUnit(value, 'mm/min', system)}
  min={speedToUnit(min, 'mm/min', system)}
  max={speedToUnit(max, 'mm/min', system)}
  step={lengthStep(step, system)}
  decimals={speedDecimals('mm/min', system)}
  onchange={(v, live) => onchange(speedFromUnit(v, 'mm/min', system), live)}
/>
