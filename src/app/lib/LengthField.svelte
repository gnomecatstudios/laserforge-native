<script lang="ts">
  /**
   * A NumberField for a length. Values, limits, steps and presets are millimetres, as stored; the
   * field shows and reads them in the unit chosen in Preferences (mm or in).
   */
  import NumberField from '$lib/ui/NumberField.svelte';
  import { preferences } from '../state/preferences.svelte';
  import { fromLength, lengthDecimals, lengthStep, lengthUnit, toLength } from './units';

  interface Props {
    label: string;
    /** mm. */
    value: number;
    /** mm. */
    min?: number;
    /** mm. */
    max?: number;
    /** mm; imperial rounds it to a tidy inch step. */
    step?: number;
    /** Decimals in mm; imperial adds about two. */
    decimals?: number;
    disabled?: boolean;
    /** Called with millimetres. */
    onchange: (mm: number, live: boolean) => void;
    testid?: string;
    compact?: boolean;
    stepper?: boolean;
    /** Show the unit inside the field. */
    showUnit?: boolean;
    /** Common values in mm. */
    presets?: number[];
    /** Common values in inches, used instead of converting `presets` when imperial is on. */
    imperialPresets?: number[];
    /** How a preset reads, given the value in the display unit and that unit. */
    presetLabel?: (value: number, unit: string) => string;
    hint?: string;
  }

  let {
    label,
    value,
    min = -Infinity,
    max = Infinity,
    step = 1,
    decimals = 0,
    disabled = false,
    onchange,
    testid,
    compact = false,
    stepper = true,
    showUnit = true,
    presets,
    imperialPresets,
    presetLabel,
    hint,
  }: Props = $props();

  const system = $derived(preferences.value.units);
  const unit = $derived(lengthUnit(system));
  const shownPresets = $derived(
    system === 'imperial' && imperialPresets
      ? imperialPresets
      : presets?.map((p) => Number(toLength(p, system).toFixed(lengthDecimals(decimals, system)))),
  );
</script>

<NumberField
  {label}
  value={toLength(value, system)}
  unit={showUnit ? unit : undefined}
  min={toLength(min, system)}
  max={toLength(max, system)}
  step={lengthStep(step, system)}
  decimals={lengthDecimals(decimals, system)}
  {disabled}
  {testid}
  {compact}
  {stepper}
  {hint}
  presets={shownPresets}
  presetLabel={presetLabel ? (v) => presetLabel(v, unit) : undefined}
  onchange={(v, live) => onchange(fromLength(v, system), live)}
/>
